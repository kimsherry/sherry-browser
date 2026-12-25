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
 *   - using storage (localStorage, IndexedDB, ...) adds a point
 *   - a domain with a score of 3 or more is blocked
 *
 * A small yellowlist of CDNs is only cookie-blocked, so pages that depend on
 * them keep working while the CDN can no longer follow the user across sites.
 */

export const TRACKER_STATE_VERSION = 1;
export const DEFAULT_BLOCK_THRESHOLD = 3;
export const MAX_SITES_PER_DOMAIN = 20;
export const MAX_DOMAINS = 5000;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Domains that are useful to load but should not keep cookies. */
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

/** Lowercase, trim, drop a trailing dot and a leading "www.". */
export function normalizeHost(host) {
  return String(host ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}

export function createTrackerState() {
  return {
    version: TRACKER_STATE_VERSION,
    domains: {},
    blockedRequests: 0,
    cookieBlockedRequests: 0,
  };
}

function createEntry() {
  return {
    sites: [],
    cookies: false,
    storage: false,
    allowed: false,
    lastSeen: 0,
    blocked: 0,
  };
}

function sanitizeEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const sites = Array.isArray(raw.sites)
    ? [...new Set(raw.sites.map(normalizeHost).filter(Boolean))].slice(0, MAX_SITES_PER_DOMAIN)
    : [];
  return {
    sites,
    cookies: Boolean(raw.cookies),
    storage: Boolean(raw.storage),
    allowed: Boolean(raw.allowed),
    lastSeen: Number.isFinite(raw.lastSeen) ? raw.lastSeen : 0,
    blocked: Number.isFinite(raw.blocked) ? Math.max(0, Math.floor(raw.blocked)) : 0,
  };
}

/** Parses persisted state. Anything unreadable becomes a fresh state. */
export function parseTrackerState(json) {
  const state = createTrackerState();
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return state;
  }
  if (!parsed || typeof parsed !== "object" || parsed.version !== TRACKER_STATE_VERSION) {
    return state;
  }
  if (parsed.domains && typeof parsed.domains === "object") {
    for (const [domain, raw] of Object.entries(parsed.domains)) {
      const key = normalizeHost(domain);
      const entry = sanitizeEntry(raw);
      if (key && entry) state.domains[key] = entry;
    }
  }
  if (Number.isFinite(parsed.blockedRequests)) {
    state.blockedRequests = Math.max(0, Math.floor(parsed.blockedRequests));
  }
  if (Number.isFinite(parsed.cookieBlockedRequests)) {
    state.cookieBlockedRequests = Math.max(0, Math.floor(parsed.cookieBlockedRequests));
  }
  return state;
}

export function serializeTrackerState(state) {
  return JSON.stringify(state);
}

function enforceDomainLimit(state) {
  const domains = Object.keys(state.domains);
  let count = domains.length;
  if (count <= MAX_DOMAINS) return;
  const removable = domains
    .filter((domain) => !state.domains[domain].allowed)
    .sort((a, b) => state.domains[a].lastSeen - state.domains[b].lastSeen);
  for (const domain of removable) {
    if (count <= MAX_DOMAINS) break;
    delete state.domains[domain];
    count -= 1;
  }
}

/**
 * Records one third-party request. Returns the domain entry, or null when the
 * request is not a third-party request.
 */
export function recordRequest(
  state,
  { firstParty, thirdParty, cookies = false, storage = false, now = Date.now() },
) {
  const site = normalizeHost(firstParty);
  const domain = normalizeHost(thirdParty);
  if (!site || !domain || site === domain) return null;

  let entry = state.domains[domain];
  const isNewDomain = !entry;
  if (isNewDomain) {
    entry = createEntry();
    state.domains[domain] = entry;
  }
  if (!entry.sites.includes(site)) {
    if (entry.sites.length >= MAX_SITES_PER_DOMAIN) entry.sites.shift();
    entry.sites.push(site);
  }
  if (cookies) entry.cookies = true;
  if (storage) entry.storage = true;
  entry.lastSeen = now;
  if (isNewDomain) enforceDomainLimit(state);
  return entry;
}

/** 0..5: up to 3 points for distinct first-party sites, plus cookies and storage. */
export function scoreDomain(entry) {
  if (!entry) return 0;
  return (
    Math.min(entry.sites?.length ?? 0, 3) +
    (entry.cookies ? 1 : 0) +
    (entry.storage ? 1 : 0)
  );
}

/** "allow", "cookieblock" or "block". */
export function getAction(state, thirdParty, { threshold = DEFAULT_BLOCK_THRESHOLD } = {}) {
  const domain = normalizeHost(thirdParty);
  const entry = state.domains[domain];
  if (!entry || entry.allowed) return "allow";
  if (scoreDomain(entry) < threshold) return "allow";
  return COOKIE_BLOCK_DOMAINS.has(domain) ? "cookieblock" : "block";
}

export function shouldBlock(state, thirdParty, options) {
  return getAction(state, thirdParty, options) === "block";
}

export function recordBlocked(state, thirdParty, { cookieBlocked = false } = {}) {
  const domain = normalizeHost(thirdParty);
  const entry = state.domains[domain];
  if (entry) entry.blocked += 1;
  if (cookieBlocked) state.cookieBlockedRequests += 1;
  else state.blockedRequests += 1;
}

/** User override: an allowed domain is never blocked or cookie-blocked. */
export function setAllowed(state, domain, allowed) {
  const key = normalizeHost(domain);
  if (!key) return null;
  let entry = state.domains[key];
  if (!entry) {
    entry = createEntry();
    state.domains[key] = entry;
  }
  entry.allowed = Boolean(allowed);
  return entry;
}

export function pruneState(state, { now = Date.now(), maxAgeMs = MAX_AGE_MS } = {}) {
  for (const [domain, entry] of Object.entries(state.domains)) {
    if (entry.allowed) continue;
    if (now - entry.lastSeen > maxAgeMs) delete state.domains[domain];
  }
  enforceDomainLimit(state);
  return state;
}

export function getStats(state, { threshold = DEFAULT_BLOCK_THRESHOLD } = {}) {
  let trackers = 0;
  let blockedDomains = 0;
  let cookieBlockedDomains = 0;
  for (const domain of Object.keys(state.domains)) {
    const entry = state.domains[domain];
    if (scoreDomain(entry) >= threshold) trackers += 1;
    const action = getAction(state, domain, { threshold });
    if (action === "block") blockedDomains += 1;
    else if (action === "cookieblock") cookieBlockedDomains += 1;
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
