/**
 * Sherry Browser Update Check
 * Asks GitHub for the latest release at most once a day, or when the user clicks
 * Check Now. Runs in the parent process, called by AboutNewTabParent
 * (patches/0002-sherry-newtab.patch). Never downloads.
 */

// Same as "version" in branding/sherry/branding.json and the v* release tag
export const SHERRY_VERSION = "0.1.0";

const LATEST_RELEASE_API =
  "https://api.github.com/repos/kimsherry/sherry-browser/releases/latest";
const RELEASE_PAGE = "https://github.com/kimsherry/sherry-browser/releases/tag/";

const PREF_ENABLED = "sherry.updates.check.enabled";
const PREF_TOR = "sherry.tor.enabled";
const PREF_LAST_CHECK = "sherry.updates.lastCheck"; // seconds, int prefs are 32-bit
const PREF_LATEST_TAG = "sherry.updates.latestTag";

const CHECK_INTERVAL_S = 24 * 60 * 60;
const TIMEOUT_MS = 10_000;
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

/** "v1.2.3" or "1.2.3" as numbers, null for anything else, pre-releases included. */
function parseVersion(tag) {
  const match = /^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(tag);
  return match && match.slice(1).map(Number);
}

export function isNewerVersion(latest, current = SHERRY_VERSION) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  const i = a.findIndex((part, index) => part !== b[index]);
  return i !== -1 && a[i] > b[i];
}

/** Resolves to true only when GitHub named a valid latest release. */
async function refreshLatestTag(prefs, request) {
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
    if (response.status === 404) prefs.clearUserPref(PREF_LATEST_TAG); // no releases
    if (!response.ok) return false;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) return false;
    const contentLength = response.headers.get("content-length");
    if (contentLength && Number(contentLength) > MAX_RESPONSE_CHARS) return false;
    const text = await response.text();
    if (text.length > MAX_RESPONSE_CHARS) return false;
    const { tag_name: tag } = JSON.parse(text);
    if (parseVersion(tag)) {
      prefs.setStringPref(PREF_LATEST_TAG, tag);
      return true;
    }
  } catch (err) {
    // Offline, timed out or not JSON: the next check is a day away
    console.warn("Sherry update check failed:", err?.message ?? err);
  } finally {
    timers.clearTimeout(timer);
  }
  return false;
}

/**
 * Resolves to { version, url } when a newer release is out, otherwise to null.
 *
 * With force, for a click on Check Now, it asks GitHub right away, even when the daily
 * check is off, and resolves to { status, version, url }. The status is "available",
 * "latest" (version is the installed one), "tor" (not checked) or "error".
 */
export async function getAvailableUpdate({
  force = false,
  prefs = Services.prefs,
  request = (url, init) => fetch(url, init),
  now = Date.now(),
} = {}) {
  // No request over Tor: it could link the Tor session to this browser
  const isTor = () => prefs.getBoolPref(PREF_TOR, false);
  const isAllowed = () => (force || prefs.getBoolPref(PREF_ENABLED, true)) && !isTor();
  const skipped = force ? { status: "tor" } : null;
  if (!isAllowed()) return skipped;

  const nowS = Math.floor(now / 1000);
  const elapsed = nowS - prefs.getIntPref(PREF_LAST_CHECK, 0);
  // Negative when the clock was set back
  if (force || elapsed < 0 || elapsed >= CHECK_INTERVAL_S) {
    // Before the request, so failures and other new tabs count as checked too
    prefs.setIntPref(PREF_LAST_CHECK, nowS);
    const refreshed = await refreshLatestTag(prefs, request);
    if (!isAllowed()) return skipped;
    // A cached tag must not pass for a fresh answer
    if (force && !refreshed) return { status: "error" };
  }

  const tag = prefs.getStringPref(PREF_LATEST_TAG, "");
  if (!isNewerVersion(tag)) return force ? { status: "latest", version: SHERRY_VERSION } : null;
  // Built here instead of taken from the response, so it can only be Sherry's page
  const update = { version: tag.replace(/^v/, ""), url: RELEASE_PAGE + tag };
  return force ? { status: "available", ...update } : update;
}
