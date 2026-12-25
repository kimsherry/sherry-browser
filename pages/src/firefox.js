/**
 * Bridge to the browser. Inside Firefox the page gets RPM* functions, limited to
 * what patches/0002-sherry-newtab.patch allows for about:newtab and about:home.
 * Without them (?embedded=1 on the dev server) prefs only live in the page.
 */
import { SHERRY_DEFAULT_PREFS } from "@chrome/scripts/sherry-prefs.mjs";

const PREF_THEME = "sherry.theme";
const PREF_BLUR = "sherry.blur.enabled";
const PREF_BLUR_INTENSITY = "sherry.blur.intensity";
const PREF_BLUR_OPACITY = "sherry.blur.opacity";
const PREF_TOR = "sherry.tor.enabled";
const PREF_UPDATE_CHECK = "sherry.updates.check.enabled";
const PREF_TRACKERS = "sherry.trackers.heuristic.enabled";
const PREF_CDN = "sherry.cdn.local.enabled";
const PREF_FAVORITES = "sherry.favorites";
const PREF_VERTICAL_TABS = "sidebar.verticalTabs";

const hasBridge = typeof window.RPMSetPref === "function";

export function isEmbedded({ protocol, search } = window.location) {
  return (
    ["about:", "chrome:", "resource:"].includes(protocol) ||
    new URLSearchParams(search).get("embedded") === "1"
  );
}

function readStringPref(pref, fallback) {
  try {
    return window.RPMGetStringPref(pref);
  } catch {
    return fallback;
  }
}

function readBoolPref(pref, fallback) {
  try {
    return window.RPMGetBoolPref(pref, fallback);
  } catch {
    return fallback;
  }
}

function readIntPref(pref, fallback) {
  try {
    return window.RPMGetIntPref(pref, fallback);
  } catch {
    return fallback;
  }
}

export function readPrefs() {
  if (!hasBridge) return { ...SHERRY_DEFAULT_PREFS };
  return {
    theme: readStringPref(PREF_THEME, SHERRY_DEFAULT_PREFS.theme),
    blurEnabled: readBoolPref(PREF_BLUR, SHERRY_DEFAULT_PREFS.blurEnabled),
    blurIntensity: readIntPref(PREF_BLUR_INTENSITY, SHERRY_DEFAULT_PREFS.blurIntensity),
    blurOpacity: readIntPref(PREF_BLUR_OPACITY, SHERRY_DEFAULT_PREFS.blurOpacity),
    torEnabled: readBoolPref(PREF_TOR, SHERRY_DEFAULT_PREFS.torEnabled),
    updateCheckEnabled: readBoolPref(PREF_UPDATE_CHECK, SHERRY_DEFAULT_PREFS.updateCheckEnabled),
    trackersHeuristicEnabled: readBoolPref(
      PREF_TRACKERS,
      SHERRY_DEFAULT_PREFS.trackersHeuristicEnabled,
    ),
    cdnLocalEnabled: readBoolPref(PREF_CDN, SHERRY_DEFAULT_PREFS.cdnLocalEnabled),
    tabLayout: readBoolPref(PREF_VERTICAL_TABS, true) ? "vertical" : "horizontal",
  };
}

// Each write crosses processes and restyles every browser window
const SLIDER_WRITE_MS = 100;
const pendingSliderWrites = new Map();
let sliderTimer = 0;

/** Sends what the sliders still hold back. Does nothing when there is nothing. */
export function flushSliderPrefs() {
  clearTimeout(sliderTimer);
  sliderTimer = 0;
  for (const [pref, value] of pendingSliderWrites) {
    window.RPMSetPref(pref, value).catch(console.error);
  }
  pendingSliderWrites.clear();
}

function writeSliderPref(pref, value) {
  pendingSliderWrites.set(pref, value);
  sliderTimer ||= setTimeout(flushSliderPrefs, SLIDER_WRITE_MS);
}

export async function writePref(key, value) {
  if (!hasBridge) return;
  if (key === "theme") await window.RPMSetPref(PREF_THEME, value);
  if (key === "blurEnabled") await window.RPMSetPref(PREF_BLUR, value);
  if (key === "blurIntensity") writeSliderPref(PREF_BLUR_INTENSITY, value);
  if (key === "blurOpacity") writeSliderPref(PREF_BLUR_OPACITY, value);
  if (key === "torEnabled") await window.RPMSetPref(PREF_TOR, value);
  if (key === "updateCheckEnabled") await window.RPMSetPref(PREF_UPDATE_CHECK, value);
  if (key === "trackersHeuristicEnabled") await window.RPMSetPref(PREF_TRACKERS, value);
  if (key === "cdnLocalEnabled") await window.RPMSetPref(PREF_CDN, value);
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

const TRACKERS_TTL_MS = 60_000;
let trackersQuery = null;
let trackersQueriedAt = 0;

/** Reads the tracking database at most once a minute; a failed query is not kept. */
export async function fetchTrackersBlocked() {
  if (!hasBridge) return 0;
  if (!trackersQuery || Date.now() - trackersQueriedAt >= TRACKERS_TTL_MS) {
    trackersQueriedAt = Date.now();
    const query = window.RPMSendQuery("Sherry:FetchTrackersBlocked");
    trackersQuery = query;
    query.catch(() => {
      if (trackersQuery === query) trackersQuery = null;
    });
  }
  return trackersQuery;
}

/** { version, url } or null. The parent process decides whether to ask GitHub. */
export async function fetchUpdate() {
  return hasBridge ? window.RPMSendQuery("Sherry:FetchUpdate") : null;
}

/** Asks GitHub now. Resolves to { status, version, url }, see sherry-update.mjs. */
export async function checkForUpdateNow() {
  if (!hasBridge) return { status: "error" };
  return window.RPMSendQuery("Sherry:FetchUpdate", { force: true });
}

export function openPrivacyReport() {
  if (hasBridge) window.RPMSendAsyncMessage("Sherry:OpenPrivacyReport");
}

const EMPTY_PRIVACY_STATS = Object.freeze({
  domains: 0,
  trackers: 0,
  blockedDomains: 0,
  cookieBlockedDomains: 0,
  blockedRequests: 0,
  cookieBlockedRequests: 0,
  cdnServed: 0,
});

/** Heuristic tracker and local CDN counters from the parent process. */
export async function fetchPrivacyStats() {
  if (!hasBridge) return { ...EMPTY_PRIVACY_STATS };
  try {
    return await window.RPMSendQuery("Sherry:FetchPrivacyStats");
  } catch {
    return { ...EMPTY_PRIVACY_STATS };
  }
}

/** Containers and the current tab's container id. */
export async function fetchContainers() {
  if (!hasBridge) return { currentUserContextId: 0, containers: [] };
  try {
    return await window.RPMSendQuery("Sherry:FetchContainers");
  } catch {
    return { currentUserContextId: 0, containers: [] };
  }
}

export function openContainerTab(userContextId) {
  if (hasBridge) window.RPMSendAsyncMessage("Sherry:OpenContainerTab", { userContextId });
}

export function openContainerSettings() {
  if (hasBridge) window.RPMSendAsyncMessage("Sherry:OpenContainersSettings");
}
