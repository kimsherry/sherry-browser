/**
 * Sherry Browser heuristic tracker engine (Privacy Badger-like).
 *
 * Pure logic with no Gecko dependencies, so it can be tested with bun. The
 * parent-process service in sherry-privacy.mjs feeds it network observations
 * and asks it what to do with each third-party request.
 *
 * Heuristic, in the spirit of Privacy Badger:
 *   - a third-party domain seen on 3 different first-party sites is a tracker
 *   - reading or writing cookies adds a point
 *   - a domain with a score of 3 or more is blocked
 *
 * Storage use (localStorage, IndexedDB, ...) is deliberately not scored: the
 * parent process only observes network traffic, so it has no signal for
 * storage access by a third-party origin.
 *
 * State is keyed by registrable domain (eTLD+1), not by full host, so a
 * tracker cannot dilute its score by rotating subdomains. The caller injects
 * a `baseDomain(host)` function (Gecko's nsIEffectiveTLDService in
 * production); without one, hosts are used as-is. The full host is still
 * passed around so the cookie-block yellowlist below can match specific
 * hosts and their subdomains.
 *
 * A small yellowlist of CDNs is only cookie-blocked, so pages that depend on
 * them keep working while the CDN can no longer follow the user across sites.
 *
 * State is bounded by two separate caps: at most MAX_DOMAINS learned
 * entries and at most MAX_ALLOWED_DOMAINS user-allowed entries, each
 * evicted oldest-first within its own bucket. The buckets are separate
 * so a full allowance bucket — however it filled — can never starve
 * learning: a newly seen tracker always has its own budget to land in,
 * and allowances are never evicted to make room for learned entries
 * (or the reverse). Age pruning likewise reaches allowed entries eventually
 * — after ALLOWED_MAX_AGE_MULTIPLIER times the normal age, counted from
 * when the user allowed the domain or it was last seen, whichever is
 * later — so allowances for domains abandoned long ago do not accumulate
 * forever, while a recent allowance is always kept.
 *
 * The domains map has a null prototype and lookups check for own
 * properties, so a hostile or corrupted key such as "__proto__" or
 * "constructor" is stored as an ordinary entry instead of throwing or
 * polluting Object.prototype.
 */

export const TRACKER_STATE_VERSION = 2;
const SUPPORTED_STATE_VERSIONS = new Set([1, TRACKER_STATE_VERSION]);
export const DEFAULT_BLOCK_THRESHOLD = 3;
export const MAX_SITES_PER_DOMAIN = 20;
export const MAX_DOMAINS = 5000;
export const MAX_ALLOWED_DOMAINS = 5000;
// Persisted-state size ceiling: 10000 bounded entries serialize far below
// this, so anything larger is corrupt or hostile and parses as fresh
// state instead of being fed to JSON.parse unbounded.
export const MAX_TRACKER_STATE_CHARS = 16 * 1024 * 1024;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
// User-allowed entries age out this many times slower than learned ones
// (about a year at the default MAX_AGE_MS): an explicit allowance should
// outlive the heuristic's memory, but not be immortal.
export const ALLOWED_MAX_AGE_MULTIPLIER = 12;

/** Hosts that are useful to load but should not keep cookies. Subdomains of
 * these hosts are cookie-blocked too (see isCookieBlockDomain). */
export const COOKIE_BLOCK_DOMAINS = new Set([
  "ajax.googleapis.com",
  "cdn.jsdelivr.net",
  "cdn.shopify.com",
  "cdnjs.cloudflare.com",
  "code.jquery.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "maxcdn.bootstrapcdn.com",
  "stackpath.bootstrapcdn.com",
  "unpkg.com",
  "use.typekit.net",
]);

/**
 * Lowercase, trim, drop a port, all trailing dots and a leading "www.".
 * The port is only stripped when there is exactly one colon, so an
 * unbracketed IPv6 literal ("::1") is left alone; a bracketed one
 * ("[::1]:8080") loses its brackets and port.
 */
export function normalizeHost(host) {
  let normalized = String(host ?? "").trim().toLowerCase();
  if (normalized.startsWith("[")) {
    const end = normalized.indexOf("]");
    if (end > 0) normalized = normalized.slice(1, end);
  } else {
    normalized = normalized.replace(/\.+$/, "");
    if (normalized.indexOf(":") === normalized.lastIndexOf(":")) {
      normalized = normalized.replace(/:\d+$/, "");
    }
  }
  return normalized.replace(/\.+$/, "").replace(/^www\./, "").replace(/\.+$/, "");
}

/**
 * State key for a host: its registrable domain (eTLD+1) when the caller
 * injects a baseDomain function, the normalized host otherwise. A baseDomain
 * that throws or returns nothing (IP literals, unknown TLDs) falls back to
 * the host itself.
 */
export function domainKey(host, baseDomain) {
  const normalized = normalizeHost(host);
  if (!normalized || typeof baseDomain !== "function") return normalized;
  try {
    return normalizeHost(baseDomain(normalized)) || normalized;
  } catch {
    return normalized;
  }
}

/** True for a yellowlisted host or any of its subdomains. */
export function isCookieBlockDomain(host) {
  const normalized = normalizeHost(host);
  if (!normalized) return false;
  for (const domain of COOKIE_BLOCK_DOMAINS) {
    if (normalized === domain || normalized.endsWith(`.${domain}`)) return true;
  }
  return false;
}

export function createTrackerState() {
  return {
    version: TRACKER_STATE_VERSION,
    // Null prototype: "__proto__" and friends are ordinary keys here.
    domains: Object.create(null),
    blockedRequests: 0,
    cookieBlockedRequests: 0,
  };
}

/**
 * Guarantees state.domains is a null-prototype map, converting a plain
 * object handed in by a caller. Copying onto a null-prototype target is
 * safe even for an own "__proto__" key: there is no setter to trigger.
 */
function ensureDomains(state) {
  const domains = state.domains;
  if (!domains || typeof domains !== "object") {
    state.domains = Object.create(null);
  } else if (Object.getPrototypeOf(domains) !== null) {
    state.domains = Object.assign(Object.create(null), domains);
  }
  return state.domains;
}

/** The entry for a key, or undefined; never an inherited property. */
function ownEntry(state, key) {
  if (!key || !state.domains || typeof state.domains !== "object") return undefined;
  return Object.hasOwn(state.domains, key) ? state.domains[key] : undefined;
}

/** A caller-supplied clock reading, or the real one when it is unusable. */
function saneNow(now) {
  return Number.isFinite(now) ? now : Date.now();
}

/** When an entry was last relevant: last seen, or allowed, if later. */
function entryTimestamp(entry) {
  return entry.allowed
    ? Math.max(entry.lastSeen || 0, entry.allowedAt || 0)
    : entry.lastSeen || 0;
}

function createEntry(host) {
  return {
    sites: [],
    cookies: false,
    allowed: false,
    // True while every host seen for this registrable domain is
    // yellowlisted. A placeholder entry created by setAllowed has seen no
    // host yet, so it starts neutral (true) and the first real request
    // decides. Per-request actions always check the actual host; this flag
    // only summarizes an entry for stats and the domain list, where no
    // single host is available.
    cookieBlockOnly: host === undefined ? true : isCookieBlockDomain(host),
    lastSeen: 0,
    // When the user last allowed this domain; 0 while not allowed. Keeps
    // an allowance for a domain that is never requested again from looking
    // infinitely old to pruneState.
    allowedAt: 0,
    blocked: 0,
  };
}

function sanitizeEntry(raw, host, now) {
  if (!raw || typeof raw !== "object") return null;
  const sites = Array.isArray(raw.sites)
    ? [
        ...new Set(
          raw.sites
            .filter((site) => typeof site === "string" && site.length <= 253)
            .map(normalizeHost)
            .filter(Boolean),
        ),
      ].slice(0, MAX_SITES_PER_DOMAIN)
    : [];
  // Timestamps are clamped into [0, now]: a future lastSeen (clock skew,
  // hand-edited state) would otherwise make the entry unprunable until
  // wall-clock time caught up with it.
  const timestamp = (value) =>
    Number.isFinite(value) ? Math.min(now, Math.max(0, value)) : 0;
  return {
    sites,
    // Strict booleans: the writer only ever stores true/false, so a
    // string "false" or 1 in the file is corruption, not a yes — least
    // of all for `allowed`, where truthiness would silently unblock.
    cookies: raw.cookies === true,
    allowed: raw.allowed === true,
    // Version 1 entries have no flag; derive it from the stored host key.
    // A stored `storage` field from version 1 is dropped: it was never
    // recorded in production and no longer scores.
    cookieBlockOnly:
      typeof raw.cookieBlockOnly === "boolean"
        ? raw.cookieBlockOnly
        : isCookieBlockDomain(host),
    lastSeen: timestamp(raw.lastSeen),
    allowedAt: timestamp(raw.allowedAt),
    blocked: Number.isFinite(raw.blocked)
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(raw.blocked)))
      : 0,
  };
}

function mergeEntry(target, entry) {
  for (const site of entry.sites) {
    if (!target.sites.includes(site) && target.sites.length < MAX_SITES_PER_DOMAIN) {
      target.sites.push(site);
    }
  }
  target.cookies = target.cookies || entry.cookies;
  // An allowance for one subdomain becomes an allowance for the whole
  // registrable domain, matching how setAllowed keys entries now.
  target.allowed = target.allowed || entry.allowed;
  target.cookieBlockOnly = target.cookieBlockOnly && entry.cookieBlockOnly;
  target.lastSeen = Math.max(target.lastSeen, entry.lastSeen);
  target.allowedAt = Math.max(target.allowedAt || 0, entry.allowedAt || 0);
  target.blocked += entry.blocked;
}

/**
 * Parses persisted state. Anything unreadable becomes a fresh state.
 * Version 1 state was keyed by full host; when a baseDomain function is
 * injected, entries for subdomains of one registrable domain are merged
 * (sites unioned, flags OR-ed, blocked counts summed) so scores survive
 * the migration instead of restarting.
 */
export function parseTrackerState(json, { baseDomain, now = Date.now() } = {}) {
  const state = createTrackerState();
  if (typeof json !== "string" || json.length > MAX_TRACKER_STATE_CHARS) return state;
  if (!Number.isFinite(now)) now = Date.now();
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return state;
  }
  if (!parsed || typeof parsed !== "object" || !SUPPORTED_STATE_VERSIONS.has(parsed.version)) {
    return state;
  }
  if (parsed.domains && typeof parsed.domains === "object") {
    for (const [domain, raw] of Object.entries(parsed.domains)) {
      const host = normalizeHost(domain);
      if (host.length > 253) continue;
      const entry = sanitizeEntry(raw, host, now);
      const key = domainKey(host, baseDomain);
      if (!key || !entry) continue;
      entry.sites = [
        ...new Set(
          entry.sites
            .map((site) => domainKey(site, baseDomain))
            .filter((site) => site && site !== key),
        ),
      ].slice(0, MAX_SITES_PER_DOMAIN);
      // Allowances persisted before allowedAt existed may have no
      // timestamp at all (allowed, never requested since). Stamp them now
      // so they get the same grace period as a fresh allowance instead of
      // being pruned as infinitely old on the first load after upgrade.
      if (entry.allowed && !entry.allowedAt && !entry.lastSeen) entry.allowedAt = now;
      const existing = ownEntry(state, key);
      if (existing) mergeEntry(existing, entry);
      else state.domains[key] = entry;
    }
  }
  if (Number.isFinite(parsed.blockedRequests)) {
    state.blockedRequests = Math.min(
      Number.MAX_SAFE_INTEGER,
      Math.max(0, Math.floor(parsed.blockedRequests)),
    );
  }
  if (Number.isFinite(parsed.cookieBlockedRequests)) {
    state.cookieBlockedRequests = Math.min(
      Number.MAX_SAFE_INTEGER,
      Math.max(0, Math.floor(parsed.cookieBlockedRequests)),
    );
  }
  enforceDomainLimit(state);
  return state;
}

export function serializeTrackerState(state) {
  return JSON.stringify(state);
}

/**
 * Hard caps, one per bucket: MAX_DOMAINS learned entries and
 * MAX_ALLOWED_DOMAINS user-allowed entries, oldest first within each.
 * Separate buckets mean a state full of allowances still learns new
 * trackers (the new entry evicts the oldest learned one, never an
 * allowance, and is never itself the immediate eviction victim just
 * because every other entry is allowed).
 */
function enforceDomainLimit(state) {
  ensureDomains(state);
  // Count first in one pass: this runs on every new domain, and the
  // common case (neither bucket over its cap) should not allocate.
  let learned = 0;
  let allowed = 0;
  for (const domain in state.domains) {
    if (state.domains[domain].allowed) allowed += 1;
    else learned += 1;
  }
  const buckets = [
    { isAllowed: false, excess: learned - MAX_DOMAINS },
    { isAllowed: true, excess: allowed - MAX_ALLOWED_DOMAINS },
  ];
  for (const { isAllowed, excess } of buckets) {
    if (excess <= 0) continue;
    const domains = Object.keys(state.domains).filter(
      (domain) => Boolean(state.domains[domain].allowed) === isAllowed,
    );
    domains.sort(
      (a, b) => entryTimestamp(state.domains[a]) - entryTimestamp(state.domains[b]),
    );
    for (const domain of domains.slice(0, excess)) delete state.domains[domain];
  }
}

/**
 * Records one third-party request. `thirdParty` is the full host; the entry
 * is keyed by its registrable domain when baseDomain is injected. Returns
 * the domain entry, or null when the request is not a third-party request.
 */
export function recordRequest(
  state,
  { firstParty, thirdParty, cookies = false, now = Date.now(), baseDomain },
) {
  now = saneNow(now);
  const site = domainKey(firstParty, baseDomain);
  const host = normalizeHost(thirdParty);
  const domain = domainKey(host, baseDomain);
  if (!site || !domain || site === domain) return null;

  ensureDomains(state);
  let entry = ownEntry(state, domain);
  const isNewDomain = !entry;
  if (isNewDomain) {
    entry = createEntry(host);
    state.domains[domain] = entry;
  } else {
    entry.cookieBlockOnly = entry.cookieBlockOnly && isCookieBlockDomain(host);
  }
  if (!entry.sites.includes(site)) {
    if (entry.sites.length >= MAX_SITES_PER_DOMAIN) entry.sites.shift();
    entry.sites.push(site);
  }
  if (cookies) entry.cookies = true;
  entry.lastSeen = now;
  if (isNewDomain) enforceDomainLimit(state);
  return entry;
}

/** 0..4: up to 3 points for distinct first-party sites, plus 1 for cookies. */
export function scoreDomain(entry) {
  if (!entry) return 0;
  return Math.min(entry.sites?.length ?? 0, 3) + (entry.cookies ? 1 : 0);
}

/**
 * "allow", "cookieblock" or "block" for a request to the given full host.
 * The entry is looked up by registrable domain, but the yellowlist check
 * uses the host itself, so ajax.googleapis.com is cookie-blocked while
 * another googleapis.com host with the same score is blocked outright.
 */
function saneThreshold(threshold) {
  return Number.isFinite(threshold) ? threshold : DEFAULT_BLOCK_THRESHOLD;
}

export function getAction(
  state,
  thirdParty,
  { threshold = DEFAULT_BLOCK_THRESHOLD, baseDomain } = {},
) {
  threshold = saneThreshold(threshold);
  const host = normalizeHost(thirdParty);
  const entry = ownEntry(state, domainKey(host, baseDomain));
  if (!entry || entry.allowed) return "allow";
  if (scoreDomain(entry) < threshold) return "allow";
  return isCookieBlockDomain(host) ? "cookieblock" : "block";
}

export function shouldBlock(state, thirdParty, options) {
  return getAction(state, thirdParty, options) === "block";
}

/**
 * Whether a response from this domain may keep its Set-Cookie header.
 * Both enforcement actions strip it: cookieblock by definition, and
 * block because a response that itself crosses the threshold (the
 * cookie that completes the score) arrives before any request could
 * be cancelled — letting it set the cookie would hand the tracker
 * exactly the identifier the block exists to deny.
 */
export function stripsResponseCookies(action) {
  return action === "block" || action === "cookieblock";
}

export function recordBlocked(state, thirdParty, { cookieBlocked = false, baseDomain } = {}) {
  const entry = ownEntry(state, domainKey(thirdParty, baseDomain));
  if (entry) entry.blocked += 1;
  if (cookieBlocked) state.cookieBlockedRequests += 1;
  else state.blockedRequests += 1;
}

/**
 * User override: an allowed domain is never blocked or cookie-blocked.
 * The allowance applies to the whole registrable domain, whichever host
 * under it was passed in.
 */
export function setAllowed(state, domain, allowed, { baseDomain, now = Date.now() } = {}) {
  now = saneNow(now);
  const key = domainKey(domain, baseDomain);
  if (!key) return null;
  ensureDomains(state);
  let entry = ownEntry(state, key);
  const isNewDomain = !entry;
  if (isNewDomain) {
    entry = createEntry();
    state.domains[key] = entry;
  }
  // Strict: only a real true allows; "false" must never unblock a domain
  entry.allowed = allowed === true;
  // Stamp the allowance so pruneState can tell a recent one from an
  // abandoned one even if the domain is never requested again.
  entry.allowedAt = entry.allowed ? now : 0;
  if (isNewDomain) enforceDomainLimit(state);
  return entry;
}

/**
 * Domains at or over the block threshold, for a management UI: blocked and
 * cookie-blocked domains, plus allowed ones (so the allowance can be
 * undone). `action` is what currently happens; an allowed domain reports
 * "allow" and keeps cookieBlockOnly so the UI can show what it would be.
 * Sorted by blocked-request count, then domain.
 */
export function listTrackerDomains(state, { threshold = DEFAULT_BLOCK_THRESHOLD } = {}) {
  threshold = saneThreshold(threshold);
  const domains = [];
  for (const [domain, entry] of Object.entries(state.domains)) {
    const score = scoreDomain(entry);
    if (score < threshold) continue;
    domains.push({
      domain,
      action: entry.allowed ? "allow" : entry.cookieBlockOnly ? "cookieblock" : "block",
      allowed: entry.allowed,
      cookieBlockOnly: entry.cookieBlockOnly,
      score,
      sites: [...entry.sites],
      cookies: entry.cookies,
      blocked: entry.blocked,
      lastSeen: entry.lastSeen,
    });
  }
  domains.sort((a, b) => b.blocked - a.blocked || a.domain.localeCompare(b.domain));
  return domains;
}

/**
 * Drops entries not relevant for maxAgeMs. Allowed entries get
 * ALLOWED_MAX_AGE_MULTIPLIER times as long, counted from the later of
 * last seen and allowed-at, so a recent allowance survives while one
 * abandoned for about a year is forgotten. An allowed entry with no
 * timestamp at all (hand-built or pre-allowedAt state that never went
 * through parseTrackerState) is kept: its age is unknown, and the domain
 * cap still bounds how many such entries can exist.
 */
export function pruneState(state, { now = Date.now(), maxAgeMs = MAX_AGE_MS } = {}) {
  now = saneNow(now);
  if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) maxAgeMs = MAX_AGE_MS;
  ensureDomains(state);
  for (const [domain, entry] of Object.entries(state.domains)) {
    // A future timestamp would keep the entry alive until the clock
    // catches up; clamp it to now so it ages from here instead
    if (entry.lastSeen > now) entry.lastSeen = now;
    if (entry.allowedAt > now) entry.allowedAt = now;
    const timestamp = entryTimestamp(entry);
    if (entry.allowed && !timestamp) continue;
    const limit = entry.allowed ? maxAgeMs * ALLOWED_MAX_AGE_MULTIPLIER : maxAgeMs;
    if (now - timestamp > limit) delete state.domains[domain];
  }
  enforceDomainLimit(state);
  return state;
}

export function getStats(state, { threshold = DEFAULT_BLOCK_THRESHOLD } = {}) {
  threshold = saneThreshold(threshold);
  let trackers = 0;
  let blockedDomains = 0;
  let cookieBlockedDomains = 0;
  for (const entry of Object.values(state.domains)) {
    if (scoreDomain(entry) < threshold) continue;
    trackers += 1;
    if (entry.allowed) continue;
    if (entry.cookieBlockOnly) cookieBlockedDomains += 1;
    else blockedDomains += 1;
  }
  return {
    domains: Object.keys(state.domains).length,
    trackers,
    blockedDomains,
    cookieBlockedDomains,
    blockedRequests: state.blockedRequests,
    cookieBlockedRequests: state.cookieBlockedRequests,
  };
}
