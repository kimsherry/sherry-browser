/**
 * Bridge to the browser. Inside Firefox the page gets RPM* functions, limited to
 * what patches/0002-sherry-newtab.patch and patches/0015-*.patch allow for
 * about:newtab and about:home. Without them (?embedded=1 on the dev server)
 * prefs only live in the page, and parent-process data reports itself as
 * unavailable instead of pretending to be zero.
 */
import {
  BLUR_INTENSITY_RANGE,
  BLUR_OPACITY_RANGE,
  SHERRY_DEFAULT_PREFS,
  SHERRY_THEMES,
  clampRange,
} from "@chrome/scripts/sherry-prefs.mjs";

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

// globalThis, so importing this module outside a window does not throw
const win = globalThis.window;
const hasBridge = typeof win?.RPMSetPref === "function";

/**
 * Whether the parent-process bridge is there. Without it (?embedded=1 on
 * the dev server) the page is a preview: callers show sample data labelled
 * as such and disable what only the browser can do, instead of leaving
 * buttons that silently do nothing.
 */
export const hasBrowserBridge = hasBridge;

export function isEmbedded({ protocol, search } = win.location) {
  return (
    ["about:", "chrome:", "resource:"].includes(protocol) ||
    new URLSearchParams(search).get("embedded") === "1"
  );
}

function readStringPref(pref, fallback) {
  try {
    return win.RPMGetStringPref(pref);
  } catch {
    return fallback;
  }
}

function readBoolPref(pref, fallback) {
  try {
    return win.RPMGetBoolPref(pref, fallback);
  } catch {
    return fallback;
  }
}

function readIntPref(pref, fallback) {
  try {
    return win.RPMGetIntPref(pref, fallback);
  } catch {
    return fallback;
  }
}

export function readPrefs() {
  if (!hasBridge) return { ...SHERRY_DEFAULT_PREFS };
  const theme = readStringPref(PREF_THEME, SHERRY_DEFAULT_PREFS.theme);
  return {
    // A hand-edited pref can hold anything; show what will actually render
    theme: SHERRY_THEMES.includes(theme) ? theme : SHERRY_DEFAULT_PREFS.theme,
    blurEnabled: readBoolPref(PREF_BLUR, SHERRY_DEFAULT_PREFS.blurEnabled),
    blurIntensity: clampRange(
      readIntPref(PREF_BLUR_INTENSITY, SHERRY_DEFAULT_PREFS.blurIntensity),
      BLUR_INTENSITY_RANGE,
      SHERRY_DEFAULT_PREFS.blurIntensity,
    ),
    blurOpacity: clampRange(
      readIntPref(PREF_BLUR_OPACITY, SHERRY_DEFAULT_PREFS.blurOpacity),
      BLUR_OPACITY_RANGE,
      SHERRY_DEFAULT_PREFS.blurOpacity,
    ),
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

// Each write crosses processes and restyles every browser window, so slider
// writes are debounced. The promise writePref returns settles with the
// debounced write itself, so a failure can still roll the UI back.
const SLIDER_WRITE_MS = 100;
const pendingSliderWrites = new Map(); // pref -> { value, waiters: [{resolve, reject}] }
let sliderTimer = 0;

/** Sends what the sliders still hold back. Does nothing when there is nothing. */
export function flushSliderPrefs() {
  clearTimeout(sliderTimer);
  sliderTimer = 0;
  const pending = [...pendingSliderWrites];
  pendingSliderWrites.clear();
  for (const [pref, { value, waiters }] of pending) {
    win.RPMSetPref(pref, value).then(
      () => waiters.forEach(({ resolve }) => resolve()),
      (error) => waiters.forEach(({ reject }) => reject(error)),
    );
  }
}

function writeSliderPref(pref, value) {
  return new Promise((resolve, reject) => {
    const pending = pendingSliderWrites.get(pref) ?? { value, waiters: [] };
    pending.value = value;
    pending.waiters.push({ resolve, reject });
    pendingSliderWrites.set(pref, pending);
    sliderTimer ||= setTimeout(flushSliderPrefs, SLIDER_WRITE_MS);
  });
}

const PREF_BY_KEY = {
  theme: PREF_THEME,
  blurEnabled: PREF_BLUR,
  torEnabled: PREF_TOR,
  updateCheckEnabled: PREF_UPDATE_CHECK,
  trackersHeuristicEnabled: PREF_TRACKERS,
  cdnLocalEnabled: PREF_CDN,
};

/** Resolves once the pref is written; rejects when the write fails. */
export async function writePref(key, value) {
  if (!hasBridge) return;
  if (key === "blurIntensity") return writeSliderPref(PREF_BLUR_INTENSITY, value);
  if (key === "blurOpacity") return writeSliderPref(PREF_BLUR_OPACITY, value);
  if (key === "tabLayout") {
    await win.RPMSetPref(PREF_VERTICAL_TABS, value === "vertical");
    return;
  }
  const pref = PREF_BY_KEY[key];
  if (pref) await win.RPMSetPref(pref, value);
}

/**
 * Favorites as JSON: "" when nothing was ever stored, "[]" for an explicitly
 * emptied list. Gecko has no localStorage on about: pages, so Firefox keeps
 * them in a pref, which about:home and about:newtab share. Writes go through
 * the parent process (Sherry:SetFavorites), which caps the size and shape;
 * the page has no RPMSetPref access to sherry.favorites itself.
 */
export function readFavoritesJson() {
  if (hasBridge) return win.RPMGetStringPref(PREF_FAVORITES);
  return globalThis.localStorage?.getItem(PREF_FAVORITES) ?? "";
}

// Keep in step with MAX_FAVORITES_JSON_CHARS in chrome/scripts/sherry-startpage.mjs
export const MAX_FAVORITES_JSON_CHARS = 256 * 1024;

export async function writeFavoritesJson(json) {
  if (typeof json !== "string" || json.length > MAX_FAVORITES_JSON_CHARS) {
    throw new Error("Favorites list is too large to store");
  }
  if (hasBridge) {
    const stored = await win.RPMSendQuery("Sherry:SetFavorites", { json });
    if (stored !== true) throw new Error("The browser refused to store Favorites");
  } else if (globalThis.localStorage) {
    globalThis.localStorage.setItem(PREF_FAVORITES, json);
  } else {
    throw new Error("No storage available for Favorites");
  }
}

const bridgeUnavailable = () => new Error("Sherry browser bridge unavailable");

const TRACKERS_TTL_MS = 60_000;
let trackersQuery = null;
let trackersQueriedAt = 0;

/** Reads the tracking database at most once a minute; a failed query is not kept. */
export async function fetchTrackersBlocked() {
  if (!hasBridge) throw bridgeUnavailable();
  if (!trackersQuery || Date.now() - trackersQueriedAt >= TRACKERS_TTL_MS) {
    trackersQueriedAt = Date.now();
    const query = win.RPMSendQuery("Sherry:FetchTrackersBlocked").then((count) => {
      if (!Number.isFinite(count)) throw new Error("Bad tracker count");
      return count;
    });
    trackersQuery = query;
    query.catch(() => {
      if (trackersQuery === query) trackersQuery = null;
    });
  }
  return trackersQuery;
}

/** { version, url } or null. The parent process decides whether to ask GitHub. */
export async function fetchUpdate() {
  return hasBridge ? win.RPMSendQuery("Sherry:FetchUpdate") : null;
}

/** Asks GitHub now. Resolves to { status, version, url }, see sherry-update.mjs. */
export async function checkForUpdateNow() {
  if (!hasBridge) return { status: "error" };
  return win.RPMSendQuery("Sherry:FetchUpdate", { force: true });
}

export function openPrivacyReport() {
  if (hasBridge) win.RPMSendAsyncMessage("Sherry:OpenPrivacyReport");
}

/**
 * Heuristic tracker and local CDN counters from the parent process.
 * Rejects when they cannot be read, so the page can say so instead of
 * showing a made-up zero.
 */
export async function fetchPrivacyStats() {
  if (!hasBridge) throw bridgeUnavailable();
  const stats = await win.RPMSendQuery("Sherry:FetchPrivacyStats");
  if (!stats || typeof stats !== "object") throw new Error("Bad privacy stats");
  return stats;
}

/** Containers and the current tab's container id. Rejects when unreadable. */
export async function fetchContainers() {
  if (!hasBridge) throw bridgeUnavailable();
  const result = await win.RPMSendQuery("Sherry:FetchContainers");
  if (!result || !Array.isArray(result.containers)) throw new Error("Bad containers");
  return result;
}

export function openContainerTab(userContextId) {
  if (hasBridge) win.RPMSendAsyncMessage("Sherry:OpenContainerTab", { userContextId });
}

export function openContainerSettings() {
  if (hasBridge) win.RPMSendAsyncMessage("Sherry:OpenContainersSettings");
}

/**
 * Learned tracker domains at or over the block threshold:
 * { domains: [{ domain, action, allowed, cookieBlockOnly, score, sites,
 * cookies, blocked, lastSeen }] }. Rejects when unreadable.
 */
export async function fetchTrackerDomains() {
  if (!hasBridge) throw bridgeUnavailable();
  const result = await win.RPMSendQuery("Sherry:FetchTrackerDomains");
  if (!result || !Array.isArray(result.domains)) throw new Error("Bad tracker domains");
  return result.domains.filter(
    (entry) => entry && typeof entry.domain === "string" && entry.domain,
  );
}

/**
 * Allows or re-blocks one tracker domain. Resolves to
 * { domain, allowed, action }, or null when the parent rejected the payload;
 * on null the caller re-fetches the list instead of trusting local state.
 */
export async function setTrackerAllowed(domain, allowed) {
  if (!hasBridge) throw bridgeUnavailable();
  return win.RPMSendQuery("Sherry:SetTrackerAllowed", { domain, allowed });
}
