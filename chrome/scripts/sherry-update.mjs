/**
 * Sherry Browser Update Check
 * Asks GitHub for the latest release at most once a day, or when the user clicks
 * Check Now. Runs in the parent process, called by AboutNewTabParent
 * (patches/0002-sherry-newtab.patch). Never downloads.
 */

// Same as "version" in branding/sherry/branding.json and the v* release tag
export const SHERRY_VERSION = "0.2.0";

const LATEST_RELEASE_API =
  "https://api.github.com/repos/kimsherry/sherry-browser/releases/latest";
const RELEASE_PAGE = "https://github.com/kimsherry/sherry-browser/releases/tag/";

const PREF_ENABLED = "sherry.updates.check.enabled";
const PREF_TOR = "sherry.tor.enabled";
const PREF_LAST_CHECK = "sherry.updates.lastCheck"; // seconds, int prefs are 32-bit
const PREF_LATEST_TAG = "sherry.updates.latestTag";

const CHECK_INTERVAL_S = 24 * 60 * 60;
// After a failed check (offline, 5xx, bad payload) the next automatic check is
// this soon instead of a full day later, so one transient failure cannot block
// update checks for 24 hours. Still long enough that opening new tabs while
// offline does not turn into a request per tab.
const RETRY_INTERVAL_S = 60 * 60;
const TIMEOUT_MS = 10_000;
// A manual (force) check comes from the Start Page, which cannot be told
// apart from a compromised page asking in a loop, so force checks are
// throttled: the last answer is replayed instead of asking GitHub again.
// Failures replay for less time, so a transient error can be retried sooner.
const FORCE_INTERVAL_MS = 5 * 60 * 1000;
const FORCE_ERROR_INTERVAL_MS = 60 * 1000;
const MAX_RESPONSE_CHARS = 64 * 1024;

// Gecko shared ES module globals have no Window, so AbortSignal.timeout() throws
// InvalidStateError and globalThis.setTimeout is undefined.
const timers =
  typeof globalThis.setTimeout === "function"
    ? {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      }
    : ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

// "v1.2.3", "1.2.3", "v1.2.3.4" and "v1.0.0-beta.1" are versions; build metadata
// ("+...") is accepted and ignored for ordering. Anything else (branch names,
// "v1.2", path traversal) is not, which also keeps the tag safe to put in a URL.
const VERSION_RE =
  /^[vV]?(\d{1,9}(?:\.\d{1,9}){2,3})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** { parts: number[], prerelease: string[] | null } or null for a non-version. */
function parseVersion(tag) {
  // A real tag is short; the cap keeps a hand-edited pref or a hostile
  // payload from feeding the regex an unbounded string
  if (typeof tag !== "string" || tag.length > 128) return null;
  const match = VERSION_RE.exec(tag.trim());
  if (!match) return null;
  return {
    parts: match[1].split(".").map(Number),
    prerelease: match[2] ? match[2].split(".") : null,
  };
}

/** Negative when a < b, 0 when equal, positive when a > b. Semver ordering. */
function compareVersions(a, b) {
  const length = Math.max(a.parts.length, b.parts.length);
  for (let i = 0; i < length; i++) {
    const diff = (a.parts[i] ?? 0) - (b.parts[i] ?? 0);
    if (diff) return diff;
  }
  // Same core version: a release outranks its own pre-releases (1.0.0 > 1.0.0-beta.1)
  if (!a.prerelease && !b.prerelease) return 0;
  if (!a.prerelease) return 1;
  if (!b.prerelease) return -1;
  for (let i = 0; ; i++) {
    const x = a.prerelease[i];
    const y = b.prerelease[i];
    if (x === undefined && y === undefined) return 0;
    if (x === undefined) return -1; // shorter list is older when it is a prefix
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNumeric = /^\d+$/.test(x);
    const yNumeric = /^\d+$/.test(y);
    if (xNumeric && yNumeric) {
      // Compare as decimal strings, not Numbers: identifiers past 2^53
      // (99999999999999999999 vs ...98) collapse to the same double and
      // would compare equal. Longer digit string wins, then lexicographic.
      const xDigits = x.replace(/^0+/, "") || "0";
      const yDigits = y.replace(/^0+/, "") || "0";
      if (xDigits.length !== yDigits.length) return xDigits.length - yDigits.length;
      if (xDigits !== yDigits) return xDigits < yDigits ? -1 : 1;
      continue;
    }
    if (xNumeric) return -1; // numeric identifiers sort before alphanumeric ones
    if (yNumeric) return 1;
    return x < y ? -1 : 1;
  }
}

export function isNewerVersion(latest, current = SHERRY_VERSION) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  return Boolean(a && b && compareVersions(a, b) > 0);
}

const stripPrefix = (tag) => tag.trim().replace(/^[vV]/, "");

/**
 * Reads a response body up to MAX_RESPONSE_CHARS bytes and no further:
 * the size cap has to bite while reading, not after text() has already
 * pulled an unbounded (chunked, no Content-Length) body into memory.
 * Returns null when the cap is exceeded. Falls back to text() for
 * responses without a readable stream, still capped after the fact.
 */
async function readCappedText(response) {
  const reader =
    typeof TextDecoder === "function" ? response.body?.getReader?.() : null;
  if (!reader) {
    const text = await response.text();
    return text.length > MAX_RESPONSE_CHARS ? null : text;
  }
  const decoder = new TextDecoder();
  let text = "";
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_CHARS) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Asks GitHub once. Resolves to one of:
 *   { outcome: "stable", tag }     a stable release; tag cached in PREF_LATEST_TAG
 *   { outcome: "none" }            no (stable) release exists yet, e.g. GitHub 404
 *   { outcome: "prerelease", tag } only a pre-release; tag may be undefined when
 *                                  GitHub flags it but the tag is not a version
 *   { outcome: "error" }           network/HTTP/payload failure; worth retrying
 * "none" and "prerelease" are definitive answers, not errors: the cached stable
 * tag is cleared so a withdrawn release stops being offered.
 */
async function doRefreshLatestTag(prefs, request) {
  const controller = new AbortController();
  const timer = timers.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await request(LATEST_RELEASE_API, {
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error",
      // The browser would send the user's languages
      headers: { Accept: "application/vnd.github+json", "Accept-Language": "en" },
      signal: controller.signal,
    });
    if (response.status === 404) {
      prefs.clearUserPref(PREF_LATEST_TAG); // no releases yet
      return { outcome: "none" };
    }
    if (!response.ok) return { outcome: "error" };
    // Size and type are judged before the body is read: a declared
    // length over the cap (or not a number at all) never gets read,
    // and readCappedText enforces the same cap while streaming for
    // chunked responses that declare nothing.
    const mediaType = (response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (mediaType !== "application/json" && !mediaType.endsWith("+json")) {
      return { outcome: "error" };
    }
    const contentLength = response.headers.get("content-length");
    if (
      contentLength !== null &&
      (!/^\d+$/.test(contentLength.trim()) ||
        Number(contentLength) > MAX_RESPONSE_CHARS)
    ) {
      return { outcome: "error" };
    }
    const text = await readCappedText(response);
    if (text === null) return { outcome: "error" };
    const release = JSON.parse(text);
    const tag = release?.tag_name;
    const parsed = parseVersion(tag);
    if (release?.draft === true) {
      prefs.clearUserPref(PREF_LATEST_TAG);
      return { outcome: "none" };
    }
    if (release?.prerelease === true || parsed?.prerelease) {
      // /releases/latest normally skips pre-releases, but a pre-release tag
      // published as a full release still lands here. Never offer it as an
      // update to stable users, and do not call it an error either.
      prefs.clearUserPref(PREF_LATEST_TAG);
      return { outcome: "prerelease", tag: parsed ? tag.trim() : undefined };
    }
    if (parsed) {
      prefs.setStringPref(PREF_LATEST_TAG, tag.trim());
      return { outcome: "stable", tag: tag.trim() };
    }
  } catch (err) {
    console.warn("Sherry update check failed:", err?.message ?? err);
  } finally {
    timers.clearTimeout(timer);
  }
  return { outcome: "error" };
}

// One in-flight GitHub request per prefs object, shared by every caller
// shape: a manual force check and a background check racing each other
// (or two background checks) must not each ask GitHub. Force-vs-force
// was already deduped by lastForceCheck below; this covers the rest.
const inFlightRefresh = new WeakMap();

function refreshLatestTag(prefs, request) {
  const existing = inFlightRefresh.get(prefs);
  if (existing) return existing;
  const promise = doRefreshLatestTag(prefs, request).finally(() => {
    if (inFlightRefresh.get(prefs) === promise) inFlightRefresh.delete(prefs);
  });
  inFlightRefresh.set(prefs, promise);
  return promise;
}

/**
 * Background check (force: false): resolves to { version, url } when a newer
 * stable release is out, otherwise to null (up to date, no release yet, only a
 * pre-release, check disabled, Tor mode, or the check failed).
 *
 * Manual check (force: true, a click on Check Now): asks GitHub right away,
 * but only while update checks are enabled — the request comes from the Start
 * Page, so honoring force over the user's off switch would let page content
 * override it — and at most once per FORCE_INTERVAL_MS (the last answer is
 * replayed in between). Resolves to exactly one of
 *   { status: "available", version, url }  newer stable release; version is the
 *                                          release's, url its GitHub page
 *   { status: "latest", version }          stable release exists, none newer;
 *                                          version is the installed one
 *   { status: "none", version }            no stable release published yet
 *                                          (GitHub 404); version is the installed one
 *   { status: "prerelease", version, url } only a pre-release is out; version/url
 *                                          are the pre-release's, omitted when
 *                                          GitHub gave no parseable tag
 *   { status: "disabled" }                 update checks are turned off
 *   { status: "tor" }                      not checked in Tor mode
 *   { status: "error" }                    the check itself failed; retry later
 */
// Last force answer per prefs object (Services.prefs in the browser, a fresh
// fake in each test): { at, result } once settled, { promise } in flight, so
// concurrent force calls share one request.
const lastForceCheck = new WeakMap();

export async function getAvailableUpdate(options = {}) {
  const { force = false, prefs = Services.prefs, now = Date.now() } = options;
  if (!force) return checkForUpdate(options);
  // The off switch and Tor mode win over force, and over a replayed answer
  if (!prefs.getBoolPref(PREF_ENABLED, true)) return { status: "disabled" };
  if (prefs.getBoolPref(PREF_TOR, false)) return { status: "tor" };
  const last = lastForceCheck.get(prefs);
  if (last?.promise) return last.promise;
  // now < last.at means the clock moved back; the replay window cannot
  // be trusted, so fall through to a real check instead of replaying
  // until the future timestamp catches up.
  if (last && now >= last.at) {
    const interval =
      last.result.status === "error" ? FORCE_ERROR_INTERVAL_MS : FORCE_INTERVAL_MS;
    if (now - last.at < interval) return { ...last.result };
  }
  const promise = checkForUpdate(options).then(
    (result) => {
      lastForceCheck.set(prefs, { at: now, result });
      return result;
    },
    (error) => {
      lastForceCheck.delete(prefs);
      throw error;
    },
  );
  lastForceCheck.set(prefs, { promise });
  return promise;
}

async function checkForUpdate({
  force = false,
  prefs = Services.prefs,
  request = (url, init) => fetch(url, init),
  now = Date.now(),
} = {}) {
  // No request over Tor: it could link the Tor session to this browser, and
  // none at all while the user has update checks off, force or not
  const skipped = () => {
    if (!force) return null;
    return prefs.getBoolPref(PREF_ENABLED, true) ? { status: "tor" } : { status: "disabled" };
  };
  const isAllowed = () =>
    prefs.getBoolPref(PREF_ENABLED, true) && !prefs.getBoolPref(PREF_TOR, false);
  if (!isAllowed()) return skipped();

  const nowS = Math.floor(now / 1000);
  const lastCheck = prefs.getIntPref(PREF_LAST_CHECK, 0);
  const elapsed = nowS - lastCheck;
  // A lastCheck in the future (clock set back, or a hand-edited/corrupt
  // pref) must not suppress checks until that future time arrives: it is
  // treated as due now, and the stamps below overwrite it with times
  // derived from now, so the bogus value does not survive the check.
  const due = !Number.isFinite(lastCheck) || elapsed < 0 || elapsed >= CHECK_INTERVAL_S;
  if (force || due) {
    // Stamp a retry deadline before the request so concurrent new tabs do not
    // all ask at once; a definitive answer below extends it to a full day,
    // while a failure leaves the short retry interval in place.
    prefs.setIntPref(PREF_LAST_CHECK, nowS - CHECK_INTERVAL_S + RETRY_INTERVAL_S);
    const { outcome, tag } = await refreshLatestTag(prefs, request);
    if (!isAllowed()) return skipped();
    if (outcome === "error") {
      // A cached tag must not pass for a fresh answer to a manual check
      if (force) return { status: "error" };
    } else {
      prefs.setIntPref(PREF_LAST_CHECK, nowS);
      if (force && outcome === "none") return { status: "none", version: SHERRY_VERSION };
      if (force && outcome === "prerelease") {
        return tag
          ? { status: "prerelease", version: stripPrefix(tag), url: RELEASE_PAGE + tag }
          : { status: "prerelease" };
      }
    }
  }

  const tag = prefs.getStringPref(PREF_LATEST_TAG, "");
  // Only stable releases are ever cached; the prerelease guard also covers a
  // tag left behind by hand or by an older build.
  if (parseVersion(tag)?.prerelease || !isNewerVersion(tag)) {
    return force ? { status: "latest", version: SHERRY_VERSION } : null;
  }
  // Built here instead of taken from the response, so it can only be Sherry's page
  const update = { version: stripPrefix(tag), url: RELEASE_PAGE + tag.trim() };
  return force ? { status: "available", ...update } : update;
}
