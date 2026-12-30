/**
 * Sherry Start Page surface guards (parent process).
 *
 * about:newtab/about:home run with an unprivileged principal and reach the
 * parent only through the messages RemotePageAccessManager allowlists
 * (patches/0002, patches/0015). Anything that page can ask for, a compromised
 * or buggy page can ask for repeatedly, so AboutNewTabParent runs the
 * expensive or state-changing requests past these guards:
 *
 *   allowAction(action)        rate limit for tab/report/settings opens
 *   allowBurst(action, ...)    sliding-window cap for state-changing writes
 *   cachedQuery(key, ttl, fn)  share one answer for repeated stat queries
 *   clearCachedQuery(key)      drop a cached answer after a state change
 *   isValidFavoritesJson(json) size/shape cap for the favorites pref write
 *
 * State is module-scoped: every AboutNewTabParent in the process shares it,
 * so opening many new tabs does not multiply the budget.
 */

// Keep in step with MAX_FAVORITES_JSON_CHARS in pages/src/firefox.js.
// 100 favorites with capped names and 2048-char URLs fit well inside this.
export const MAX_FAVORITES_JSON_CHARS = 256 * 1024;
const MAX_FAVORITES = 100;
// Keep in step with pages/src/favorites.js, which sanitizes to exactly
// these caps before saving: names are counted in graphemes (60 emoji are
// 60, not 120 UTF-16 code units) with a code-unit ceiling for storage,
// and URLs are capped in their stored, percent-encoded form.
export const MAX_FAVORITE_NAME_GRAPHEMES = 60;
export const MAX_FAVORITE_NAME_CODE_UNITS = 2048;
export const MAX_FAVORITE_URL_LENGTH = 2048;
const MAX_FAVORITE_ICON_CHARS = 32;
const FAVORITE_FIELDS = new Set(["name", "url", "icon"]);

const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** Grapheme count, or null when the engine cannot segment. */
function graphemeCount(text) {
  if (!graphemeSegmenter) return null;
  let count = 0;
  for (const _part of graphemeSegmenter.segment(text)) {
    count += 1;
    if (count > MAX_FAVORITE_NAME_GRAPHEMES) break;
  }
  return count;
}

const lastActionAt = new Map(); // action -> ms timestamp of last allowed call
const burstWindows = new Map(); // action -> ms timestamps inside the window
const queryCache = new Map(); // key -> { at, promise }

/**
 * True at most once per minIntervalMs per action. A refused call does not
 * extend the window, so a steady stream of spam cannot lock the user out
 * for longer than one interval after it stops.
 */
export function allowAction(action, minIntervalMs = 1000, now = Date.now()) {
  if (typeof action !== "string" || !action) return false;
  const last = lastActionAt.get(action);
  if (last !== undefined && now - last < minIntervalMs && now >= last) return false;
  lastActionAt.set(action, now);
  return true;
}

/**
 * True at most `limit` times per sliding `windowMs` per action, for
 * state-changing requests a person legitimately makes in bursts —
 * toggling several tracker domains, a run of favorite edits — that a
 * compromised page must not be able to loop without bound (each
 * SetFavorites writes the pref file; each SetTrackerAllowed can create
 * a persisted allowance). Refused calls are not recorded, so spam does
 * not extend its own lockout past the window.
 */
export function allowBurst(action, limit, windowMs, now = Date.now()) {
  if (typeof action !== "string" || !action) return false;
  if (!Number.isInteger(limit) || limit <= 0) return false;
  if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isFinite(now)) return false;
  // Entries from the future mean the clock moved back; they cannot be
  // aged against this window, so drop them instead of locking out
  // until wall-clock time catches up.
  const recent = (burstWindows.get(action) ?? []).filter(
    (at) => at <= now && now - at < windowMs,
  );
  if (recent.length >= limit) {
    burstWindows.set(action, recent);
    return false;
  }
  recent.push(now);
  burstWindows.set(action, recent);
  return true;
}

/**
 * Runs query() at most once per ttlMs per key and shares its promise with
 * concurrent callers. A rejected query is evicted immediately, so failures
 * are retried by the next caller instead of being served from cache.
 */
export function cachedQuery(key, ttlMs, query, now = Date.now()) {
  const cached = queryCache.get(key);
  if (cached && now - cached.at < ttlMs && now >= cached.at) return cached.promise;
  const promise = Promise.resolve().then(query);
  const entry = { at: now, promise };
  queryCache.set(key, entry);
  promise.catch(() => {
    if (queryCache.get(key) === entry) queryCache.delete(key);
  });
  return promise;
}

export function clearCachedQuery(key) {
  queryCache.delete(key);
}

/**
 * Whether one stored-form favorite URL may be kept: http(s) only (https is
 * stored scheme-less), no credentials, no whitespace/control/backslash
 * tricks the URL parser would silently reinterpret, a real host, and no
 * port 0. Mirrors normalizeUrl in pages/src/favorites.js, which produces
 * the stored form; this is the check a compromised page cannot skip.
 */
function isValidFavoriteUrl(url) {
  if (typeof url !== "string" || !url || url.length > MAX_FAVORITE_URL_LENGTH) {
    return false;
  }
  if (/[\u0000-\u0020\u007f]/.test(url)) return false;
  if (/^[/\\]{2}/.test(url) || /^[^/?#]*\\/.test(url)) return false;
  const hasWebScheme = /^https?:\/\//i.test(url);
  // "name:" is a scheme unless a port follows, as in localhost:3000; any
  // scheme but http(s) (javascript:, data:, file:, ...) is not a favorite
  if (!hasWebScheme && /^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(url)) return false;
  let parsed;
  try {
    parsed = new URL(hasWebScheme ? url : `https://${url}`);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || !parsed.hostname) return false;
  if (parsed.port === "0") return false;
  const hostname = parsed.hostname.replace(/\.+$/, "");
  if (!hostname || hostname.startsWith(".") || hostname.includes("..")) return false;
  // Scheme-less input must name a host, not a bare word: a dot, an IP
  // literal, or localhost, exactly as normalizeUrl requires
  if (!hasWebScheme && !/[.[]/.test(hostname) && hostname !== "localhost") return false;
  // Hostname labels DNS does not allow (underscores, edge hyphens,
  // over-long labels or hostnames), as in normalizeUrl; IP literals were
  // already validated by parsing
  const isIpLiteral = hostname.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(hostname);
  if (!isIpLiteral) {
    if (hostname.length > 253) return false;
    const labelOk = /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i;
    if (hostname.split(".").some((label) => label.length > 63 || !labelOk.test(label))) {
      return false;
    }
  }
  return true;
}

/**
 * Whether a favorites payload from the Start Page may be stored in the
 * sherry.favorites pref: a JSON array of at most 100 { name, url, icon }
 * entries — no other fields — with bounded fields and web URLs only.
 * The page sanitizes too; this is the parent-side cap a compromised page
 * cannot talk its way past, and it keeps a multi-megabyte string out of
 * the pref file.
 */
export function isValidFavoritesJson(json) {
  if (typeof json !== "string" || json.length > MAX_FAVORITES_JSON_CHARS) return false;
  let list;
  try {
    list = JSON.parse(json);
  } catch {
    return false;
  }
  if (!Array.isArray(list) || list.length > MAX_FAVORITES) return false;
  return list.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    if (!Object.keys(item).every((key) => FAVORITE_FIELDS.has(key))) return false;
    if (!isValidFavoriteUrl(item.url)) return false;
    if (item.name !== undefined) {
      if (typeof item.name !== "string") return false;
      if (item.name.length > MAX_FAVORITE_NAME_CODE_UNITS) return false;
      // Without Intl.Segmenter the grapheme count cannot be verified; the
      // code-unit ceiling above still bounds storage, and the page's own
      // sanitizer enforces the grapheme cap before saving.
      const graphemes = graphemeCount(item.name);
      if (graphemes !== null && graphemes > MAX_FAVORITE_NAME_GRAPHEMES) return false;
    }
    if (
      item.icon !== undefined &&
      (typeof item.icon !== "string" ||
        item.icon.length > MAX_FAVORITE_ICON_CHARS ||
        !/^[a-z][a-z-]*$/.test(item.icon))
    ) {
      return false;
    }
    return true;
  });
}

/** The single lazy getter AboutNewTabParent imports (patches/0002). */
export const startPageGuard = {
  allowAction,
  allowBurst,
  cachedQuery,
  clearCachedQuery,
  isValidFavoritesJson,
  MAX_FAVORITES_JSON_CHARS,
};
