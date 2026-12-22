/**
 * Bridge to the browser. Inside Firefox the page gets RPM* functions, limited to
 * what patches/0002-sherry-newtab.patch allows for about:newtab and about:home.
 * Without them (?embedded=1 on the dev server) prefs only live in the page.
 */
import { SHERRY_DEFAULT_PREFS } from "@chrome/scripts/sherry-prefs.mjs";

const PREF_THEME = "sherry.theme";
const PREF_BLUR = "sherry.blur.enabled";
const PREF_FAVORITES = "sherry.favorites";
const PREF_VERTICAL_TABS = "sidebar.verticalTabs";

const hasBridge = typeof window.RPMSetPref === "function";

export function isEmbedded({ protocol, search } = window.location) {
  return (
    ["about:", "chrome:", "resource:"].includes(protocol) ||
    new URLSearchParams(search).get("embedded") === "1"
  );
}

export function readPrefs() {
  if (!hasBridge) return { ...SHERRY_DEFAULT_PREFS };
  return {
    theme: window.RPMGetStringPref(PREF_THEME),
    blurEnabled: window.RPMGetBoolPref(PREF_BLUR, SHERRY_DEFAULT_PREFS.blurEnabled),
    tabLayout: window.RPMGetBoolPref(PREF_VERTICAL_TABS, true) ? "vertical" : "horizontal",
  };
}

export async function writePref(key, value) {
  if (!hasBridge) return;
  if (key === "theme") await window.RPMSetPref(PREF_THEME, value);
  if (key === "blurEnabled") await window.RPMSetPref(PREF_BLUR, value);
  if (key === "tabLayout") await window.RPMSetPref(PREF_VERTICAL_TABS, value === "vertical");
}

/**
 * Favorites as JSON, empty when there are none. Gecko has no localStorage on about:
 * pages, so Firefox keeps them in a pref, which about:home and about:newtab share.
 */
export function readFavoritesJson() {
  if (hasBridge) return window.RPMGetStringPref(PREF_FAVORITES);
  return localStorage.getItem(PREF_FAVORITES) ?? "";
}

export async function writeFavoritesJson(json) {
  if (hasBridge) await window.RPMSetPref(PREF_FAVORITES, json);
  else localStorage.setItem(PREF_FAVORITES, json);
}

export async function fetchTrackersBlocked() {
  return hasBridge ? window.RPMSendQuery("Sherry:FetchTrackersBlocked") : 0;
}

export function openPrivacyReport() {
  if (hasBridge) window.RPMSendAsyncMessage("Sherry:OpenPrivacyReport");
}
