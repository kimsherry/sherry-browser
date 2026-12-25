import { readFavoritesJson, writeFavoritesJson } from "./firefox.js";

const MAX_FAVORITES = 100;
const MAX_NAME_LENGTH = 60;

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
  const hasWebScheme = /^https?:\/\//i.test(value);
  // "name:" is a scheme unless a port follows, as in localhost:3000
  if (!value || (!hasWebScheme && /^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(value))) return null;

  let url;
  try {
    url = new URL(toHref(value));
  } catch {
    return null;
  }
  const hasEmptyLabel = url.hostname.startsWith(".") || url.hostname.includes("..");
  const isHost = /[.[]/.test(url.hostname) || url.hostname === "localhost";
  // user@host is more likely an email address, and passwords do not belong here
  if (url.username || url.password || hasEmptyLabel || (!hasWebScheme && !isHost)) return null;

  const isBareHost = url.pathname === "/" && !url.search && !url.hash;
  return (isBareHost ? url.origin : url.href).replace(/^https:\/\//, "");
}

export function defaultName(url) {
  return new URL(toHref(url)).hostname.replace(/^www\./, "");
}

function parse(json) {
  let stored;
  try {
    stored = JSON.parse(json);
  } catch {
    return DEFAULT_FAVORITES;
  }
  if (!Array.isArray(stored)) return DEFAULT_FAVORITES;

  const byUrl = new Map();
  for (const item of stored) {
    if (byUrl.size >= MAX_FAVORITES) break;
    const url = normalizeUrl(item?.url);
    if (!url || byUrl.has(url)) continue;
    const rawName = typeof item.name === "string" ? item.name.trim() : "";
    const name = rawName ? rawName.slice(0, MAX_NAME_LENGTH) : defaultName(url);
    const icon = typeof item.icon === "string" && item.icon ? item.icon : undefined;
    byUrl.set(url, { name, url, icon });
  }
  return byUrl.size ? [...byUrl.values()] : DEFAULT_FAVORITES;
}

// What the page shows, as stored
let shownJson = null;

export function loadFavorites() {
  try {
    shownJson = readFavoritesJson();
    return parse(shownJson);
  } catch {
    // Storage is blocked
    return DEFAULT_FAVORITES;
  }
}

/** Returns the list to show: an empty one brings the defaults back. */
export function saveFavorites(favorites) {
  const list = favorites.slice(0, MAX_FAVORITES);
  shownJson = list.length ? JSON.stringify(list) : "";
  writeFavoritesJson(shownJson).catch(console.error);
  return list.length ? list : DEFAULT_FAVORITES;
}

/** Another tab may have changed the list, or this one was preloaded before it did. */
export function watchFavorites(onChange) {
  const listener = () => {
    if (document.visibilityState !== "visible") return;
    const previous = shownJson;
    const favorites = loadFavorites();
    if (shownJson !== previous) onChange(favorites);
  };
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
