/**
 * Pure helpers for the browser-shell preview (App.jsx): turning address-bar
 * input into a tab target, and minting tab ids that cannot collide.
 */
import { displayHost, truncateGraphemes } from "./display-text.js";
import { normalizeUrl, toHref } from "./favorites.js";

// The preview has no search-engine setting of its own; non-address input is
// shown as a search on a privacy-respecting engine rather than as a bogus
// host. This only shapes the preview tab, never a real navigation.
const SEARCH_URL = "duckduckgo.com/?q=";

/**
 * Resolves address-bar input the way a browser would:
 *   "example.com/path"  -> that site (normalized, https implied)
 *   "bücher.example"    -> the site, titled with the readable host
 *   "about:newtab"      -> the internal page
 *   anything else       -> a web search for the typed text
 * Returns { url, title, icon, isSearch }, or null for empty input. The url
 * keeps the stored form used across the preview (https left out).
 */
export function resolveAddressInput(input) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value) return null;

  const about = /^about:([a-z][a-z\d-]*)(#[^\s]*)?$/i.exec(value);
  if (about) {
    const page = about[1].toLowerCase();
    return {
      url: `about:${page}${about[2] ?? ""}`,
      title: page === "newtab" || page === "home" ? "Sherry" : `about:${page}`,
      icon: page === "protections" ? "shield" : "compass",
      isSearch: false,
    };
  }

  // A space means the user typed words, not an address — even when the first
  // word looks like a host ("example.com recipes" is a search)
  const normalized = /\s/.test(value) ? null : normalizeUrl(value);
  if (normalized) {
    const { hostname, pathname } = new URL(toHref(normalized));
    const host = displayHost(hostname.replace(/^www\./, ""));
    return {
      url: normalized,
      title: pathname && pathname !== "/" ? `${host}${pathname}` : host,
      icon: "article",
      isSearch: false,
    };
  }

  return {
    url: `${SEARCH_URL}${encodeURIComponent(value)}`,
    title: truncateGraphemes(value, 60),
    icon: "search",
    isSearch: true,
  };
}

let fallbackCounter = 0;

/**
 * A tab id that cannot repeat within the session: a UUID where the engine
 * offers one, otherwise time + a monotonic counter + randomness. The old
 * Date.now()-only id collided when two tabs opened in the same millisecond.
 */
export function makeTabId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `tab-${uuid}`;
  fallbackCounter += 1;
  return `tab-${Date.now()}-${fallbackCounter}-${Math.random().toString(36).slice(2, 10)}`;
}
