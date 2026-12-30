import { displayHost, graphemes, truncateGraphemes } from "./display-text.js";
import { readFavoritesJson, writeFavoritesJson } from "./firefox.js";

export const MAX_FAVORITES = 100;
// Keep in step with the same-named caps in chrome/scripts/sherry-startpage.mjs,
// the parent-side guard a save has to pass: a name is at most 60 graphemes
// (what the user sees) and at most 2048 UTF-16 code units (what storage
// pays — one grapheme can carry arbitrarily many combining marks), and a
// stored URL is at most 2048 characters after percent-encoding.
export const MAX_FAVORITE_NAME_GRAPHEMES = 60;
export const MAX_FAVORITE_NAME_CODE_UNITS = 2048;
export const MAX_FAVORITE_URL_LENGTH = 2048;
const MAX_NAME_LENGTH = MAX_FAVORITE_NAME_GRAPHEMES;
const MAX_URL_LENGTH = MAX_FAVORITE_URL_LENGTH;
const KNOWN_ICONS = new Set(["article", "book", "code", "compass", "glasses", "grid", "image", "shield"]);

const DEFAULT_FAVORITES = [
  { name: "Apple Developer", url: "developer.apple.com", icon: "code" },
  { name: "Wikipedia", url: "wikipedia.org", icon: "book" },
  { name: "The Verge", url: "theverge.com", icon: "article" },
  { name: "Unsplash", url: "unsplash.com", icon: "image" },
  { name: "Are.na", url: "are.na", icon: "grid" },
];

/** URLs are stored without "https://", see normalizeUrl. */
export function toHref(url) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * Turns user input into a stored URL: https is implied and left out, http is kept.
 * Returns null for anything that is not a web address, such as javascript: URLs.
 */
export function normalizeUrl(input) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (value.length > MAX_URL_LENGTH) return null;
  // No whitespace or control characters anywhere: the URL parser silently
  // strips tabs/newlines ("exa\tmple.com" becomes example.com) and encodes
  // spaces in paths, so what was typed is not what would be stored. A
  // favorite is typed or pasted deliberately; make the user fix it.
  if (/[\u0000-\u0020\u007f]/.test(value)) return null;
  // The parser treats backslashes as slashes in web URLs, so "\\evil.example"
  // or "example.com\\path" would be stored as a different address than typed,
  // and a protocol-relative "//evil.example" would silently gain https.
  // A backslash past the host (in a path or query) is left to the parser.
  if (/^[/\\]{2}/.test(value) || /^[^/?#]*\\/.test(value)) return null;
  const hasWebScheme = /^https?:\/\//i.test(value);
  // "name:" is a scheme unless a port follows, as in localhost:3000
  if (!value || (!hasWebScheme && /^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(value))) return null;

  let url;
  try {
    url = new URL(toHref(value));
  } catch {
    return null;
  }
  // example.com. is the same host as example.com; store the plain form
  if (url.hostname.endsWith(".")) {
    try {
      url.hostname = url.hostname.replace(/\.+$/, "");
    } catch {
      return null;
    }
  }
  const hasEmptyLabel = url.hostname.startsWith(".") || url.hostname.includes("..");
  const isHost = /[.[]/.test(url.hostname) || url.hostname === "localhost";
  // user@host is more likely an email address, and passwords do not belong here
  if (url.username || url.password || hasEmptyLabel || (!hasWebScheme && !isHost)) return null;
  // Port 0 is not a port anything listens on; the parser keeps it verbatim
  if (url.port === "0") return null;
  // Hostname labels the parser happily keeps but DNS does not allow:
  // leading/trailing hyphens, underscores, over-long labels or hostnames.
  // IP literals (v4 dotted, v6 bracketed) are already validated by parsing.
  const isIpLiteral = url.hostname.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname);
  if (!isIpLiteral) {
    if (url.hostname.length > 253) return null;
    const labelOk = /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i;
    if (url.hostname.split(".").some((label) => label.length > 63 || !labelOk.test(label))) {
      return null;
    }
  }

  const isBareHost = url.pathname === "/" && !url.search && !url.hash;
  const stored = (isBareHost ? url.origin : url.href).replace(/^https:\/\//, "");
  // The input cap above does not bound the stored form: percent-encoding
  // expands a non-ASCII path up to sixfold, past what the parent-side
  // guard (and the favorites pref budget) accepts. Reject here, where the
  // user can shorten it, instead of failing the whole save later.
  return stored.length > MAX_URL_LENGTH ? null : stored;
}

/**
 * Identity of a favorite for duplicate checks. Addresses that differ only in
 * ways that do not change the site — www. vs bare host, http vs https, a
 * trailing dot on the host, a scheme-default port, a trailing slash, the fragment,
 * or query parameter order — share a key. Returns null for a non-web URL.
 */
export function favoriteUrlKey(input) {
  const normalized = normalizeUrl(input);
  if (!normalized) return null;
  const url = new URL(toHref(normalized));
  const host = url.hostname.replace(/\.+$/, "").replace(/^www\./, "");
  // The parser already erased the scheme's own default port (http:80,
  // https:443), so any port still present is non-default for its scheme —
  // http://example.com:443 is a different origin from https://example.com
  // and must not share its key just because 443 is https's default.
  const port = url.port;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const query = [...url.searchParams.entries()]
    .sort(([aKey, aValue], [bKey, bValue]) => aKey.localeCompare(bKey) || aValue.localeCompare(bValue))
    // Encoded, so "?a=b%26c=d" cannot collide with "?a=b&c=d"
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
  return `${host}${port ? `:${port}` : ""}${path}${query ? `?${query}` : ""}`;
}

/**
 * The name a favorite gets when the user typed none: the host, readable.
 * An IDN host is stored as xn-- punycode in the URL but shown decoded
 * (bücher.example, not xn--bcher-kva.example).
 */
export function defaultName(url) {
  return displayHost(new URL(toHref(url)).hostname.replace(/^www\./, ""));
}

/** Whether Icon.jsx can draw this icon; anything else falls back to an initial. */
export function isKnownIcon(icon) {
  return typeof icon === "string" && KNOWN_ICONS.has(icon);
}

/**
 * The one place a favorites list is cleaned: URLs normalized and validated
 * (javascript: and friends dropped), semantic duplicates removed keeping the
 * first, names trimmed and capped, unknown icons dropped, list capped.
 * Used for both stored JSON and anything handed to saveFavorites, so a caller
 * cannot store what loadFavorites would refuse to show.
 */
export function sanitizeFavorites(list) {
  if (!Array.isArray(list)) return [];
  const byKey = new Map();
  for (const item of list) {
    if (byKey.size >= MAX_FAVORITES) break;
    const url = normalizeUrl(item?.url);
    if (!url) continue;
    const key = favoriteUrlKey(url);
    if (byKey.has(key)) continue;
    const rawName = typeof item.name === "string" ? item.name.trim() : "";
    // Names saved before IDNs were decoded may literally be the punycode
    // host; that was a generated default, not a name the user chose
    const punycodeHost = new URL(toHref(url)).hostname.replace(/^www\./, "");
    const chosen = rawName && rawName !== punycodeHost ? rawName : defaultName(url);
    // 60 graphemes: slicing by UTF-16 units could split an emoji in half.
    // Then the code-unit cap the parent guard enforces, dropping whole
    // graphemes from the end; a single grapheme over the cap (a combining-
    // mark pile-up) falls back to the host name rather than storing "".
    const parts = graphemes(truncateGraphemes(chosen, MAX_NAME_LENGTH));
    let codeUnits = parts.reduce((sum, part) => sum + part.length, 0);
    while (parts.length && codeUnits > MAX_FAVORITE_NAME_CODE_UNITS) {
      codeUnits -= parts.pop().length;
    }
    const name = parts.join("") || defaultName(url);
    const icon = isKnownIcon(item.icon) ? item.icon : undefined;
    byKey.set(key, { name, url, icon });
  }
  return [...byKey.values()];
}

const defaultFavorites = () => sanitizeFavorites(DEFAULT_FAVORITES);

function parse(json) {
  // Nothing stored yet (first run): the defaults. An explicitly saved empty
  // list is stored as "[]", so deleting every favorite stays deleted.
  if (json === "" || json === null || json === undefined) {
    return { favorites: defaultFavorites(), corrupt: false };
  }
  let stored;
  try {
    stored = JSON.parse(json);
  } catch {
    stored = null;
  }
  if (!Array.isArray(stored)) {
    // Something was stored but cannot be read as a list. Showing the
    // defaults here would resurrect favorites the user may have deleted,
    // and the next save would then write those defaults over whatever is
    // left of the real list. Show an empty list and say so instead; only
    // a deliberate add/edit writes, and it writes just that change.
    return { favorites: [], corrupt: true };
  }
  return { favorites: sanitizeFavorites(stored), corrupt: false };
}

// What the page shows, as stored, and whether that stored value was corrupt
let shownJson = null;
let shownCorrupt = false;

/** Whether the last read found a stored value that is not a favorites list. */
export function favoritesStorageCorrupt() {
  return shownCorrupt;
}

/**
 * The stored list as it is right now, or null when storage cannot be read.
 * Callers merging an edit with another tab's changes use this so a blocked
 * read is not mistaken for the defaults (which would resurrect them on save).
 */
export function readLatestFavorites() {
  let json;
  try {
    json = readFavoritesJson();
  } catch {
    shownCorrupt = false;
    return null;
  }
  shownJson = json;
  const { favorites, corrupt } = parse(json);
  shownCorrupt = corrupt;
  return favorites;
}

export function loadFavorites() {
  // Storage is blocked: show the defaults rather than an empty page
  return readLatestFavorites() ?? defaultFavorites();
}

/**
 * Sanitizes and stores the list, resolving to what was stored (possibly
 * empty). Rejects when the write fails, leaving the shown state untouched so
 * the caller can roll its UI back.
 */
export async function saveFavorites(favorites) {
  const list = sanitizeFavorites(favorites);
  const json = JSON.stringify(list);
  const previousJson = shownJson;
  shownJson = json;
  try {
    await writeFavoritesJson(json);
  } catch (error) {
    if (shownJson === json) shownJson = previousJson;
    throw error;
  }
  // What is stored now is the list just written, corrupt no longer
  if (shownJson === json) shownCorrupt = false;
  return list;
}

// Keep in step with PREF_FAVORITES in firefox.js: the localStorage key the
// preview falls back to. In Firefox the list lives in a pref, which has no
// storage event, so the visibility check below is what catches changes there.
const FAVORITES_STORAGE_KEY = "sherry.favorites";

/**
 * Another tab may have changed the list, or this one was preloaded before it
 * did. The callback also hears whether the stored value turned out corrupt,
 * so the page can warn instead of silently emptying.
 *
 * Two signals: becoming visible again (a preloaded or backgrounded tab
 * re-reads), and the storage event, which fires in other documents the
 * moment the preview's localStorage list is written — so a second visible
 * window updates immediately instead of on its next focus change.
 */
export function watchFavorites(onChange) {
  const check = (requireVisible) => {
    if (requireVisible && document.visibilityState !== "visible") return;
    const previous = shownJson;
    const favorites = readLatestFavorites();
    if (favorites && shownJson !== previous) {
      onChange(favorites, { corrupt: shownCorrupt });
    }
  };
  const listener = () => check(true);
  const storageListener = (event) => {
    // key is null when storage was cleared wholesale
    if (event.key !== null && event.key !== FAVORITES_STORAGE_KEY) return;
    check(false);
  };
  document.addEventListener("visibilitychange", listener);
  const win = globalThis.window;
  win?.addEventListener?.("storage", storageListener);
  return () => {
    document.removeEventListener("visibilitychange", listener);
    win?.removeEventListener?.("storage", storageListener);
  };
}
