/**
 * Sherry Browser Chrome Bootstrap
 * Binds Firefox preferences to the data-sherry-* attributes of a browser window.
 * Imported into each browser window by patches/0001-load-sherry-chrome.patch.
 */

import {
  SHERRY_DEFAULT_PREFS,
  applySherryPrefs,
  attachFocusModalityTracker,
  sanitizeSavedTorPrefs,
  torSyncAction,
} from "./sherry-prefs.mjs";

// Shared system global, so AboutNewTabParent sees the same service instance.
const { ensurePrivacyService } = ChromeUtils.importESModule(
  "chrome://browser/content/sherry/scripts/sherry-privacy.mjs",
);

const PREF_THEME = "sherry.theme";
const PREF_BLUR = "sherry.blur.enabled";
const PREF_BLUR_INTENSITY = "sherry.blur.intensity";
const PREF_BLUR_OPACITY = "sherry.blur.opacity";
const PREF_TOR = "sherry.tor.enabled";
const PREF_TOR_SAVED = "sherry.tor.savedPrefs";
// Set only while the Tor proxy prefs below are applied. Without this marker a
// window opening with Tor off cannot tell "Tor was on, restore the user's
// values" from "Tor was never on, leave the user's values alone".
const PREF_TOR_ACTIVE = "sherry.tor.active";
const PREF_VERTICAL_TABS = "sidebar.verticalTabs";
const OBSERVED_PREFS = [
  PREF_THEME,
  PREF_BLUR,
  PREF_BLUR_INTENSITY,
  PREF_BLUR_OPACITY,
  PREF_VERTICAL_TABS,
];

// Local Tor daemon, docs/TOR-MODE.md. The Start Page can only flip sherry.tor.enabled,
// so a compromised content process cannot point the browser at another proxy.
const TOR_PROXY_PREFS = [
  // WebRTC can send UDP around the proxy. proxy_only covers pages that were already
  // open and still have the API.
  ["media.peerconnection.enabled", false],
  ["media.peerconnection.ice.proxy_only", true],
  ["network.proxy.socks", "127.0.0.1"],
  ["network.proxy.socks_port", 9050],
  ["network.proxy.socks_version", 5],
  ["network.proxy.socks_remote_dns", true],
  ["network.proxy.socks5_remote_dns", true],
  ["network.dns.blockDotOnion", false],
  // QUIC uses UDP and would bypass the SOCKS proxy.
  ["network.http.http3.enable", false],
  // No direct connections for system requests, and nothing that outranks SOCKS
  ["network.proxy.failover_direct", false],
  ["network.proxy.allow_bypass", false],
  ["network.proxy.http", ""],
  ["network.proxy.http_port", 0],
  ["network.proxy.ssl", ""],
  ["network.proxy.ssl_port", 0],
  ["network.proxy.ftp", ""],
  ["network.proxy.backup.ssl", ""],
  ["network.proxy.backup.ssl_port", 0],
  ["network.proxy.backup.ftp", ""],
  ["network.proxy.backup.ftp_port", 0],
  ["network.proxy.no_proxies_on", ""],
  // DoH would bypass Tor's resolver; Tor resolves names through SOCKS5.
  ["network.trr.mode", 5],
  ["network.predictor.enabled", false],
  ["network.proxy.type", 1], // last, once the address is in place
];

function readPref(pref, type, fallback) {
  const { prefs } = Services;
  try {
    if (type === "bool") return prefs.getBoolPref(pref, fallback);
    if (type === "int") return prefs.getIntPref(pref, fallback);
    return prefs.getStringPref(pref, fallback);
  } catch {
    // A pref with an unexpected type must not break the whole bootstrap.
    return fallback;
  }
}

function setPref(pref, value) {
  const { prefs } = Services;
  const type =
    typeof value === "boolean"
      ? prefs.PREF_BOOL
      : typeof value === "number"
        ? prefs.PREF_INT
        : prefs.PREF_STRING;
  try {
    if (prefs.getPrefType(pref) !== prefs.PREF_INVALID && prefs.getPrefType(pref) !== type) {
      prefs.clearUserPref(pref);
    }
    if (type === prefs.PREF_BOOL) prefs.setBoolPref(pref, value);
    else if (type === prefs.PREF_INT) prefs.setIntPref(pref, value);
    else prefs.setStringPref(pref, value);
  } catch (error) {
    console.error(`Sherry: failed to set ${pref}`, error);
  }
}

function isTorEnabled() {
  return readPref(PREF_TOR, "bool", SHERRY_DEFAULT_PREFS.torEnabled);
}

function readSavedTorPrefs() {
  try {
    const raw = Services.prefs.getStringPref(PREF_TOR_SAVED, "");
    // The pref is editable in about:config; only well-typed entries
    // may be restored into proxy/WebRTC prefs (sanitizeSavedTorPrefs)
    return raw ? sanitizeSavedTorPrefs(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

// Remembers the user's own values before Tor mode overwrites them, so turning
// Tor off restores them instead of clearing them.
function saveTorPrefs() {
  if (readSavedTorPrefs()) return;
  const { prefs } = Services;
  const saved = {};
  for (const [pref] of TOR_PROXY_PREFS) {
    if (!prefs.prefHasUserValue(pref)) continue;
    const type = prefs.getPrefType(pref);
    if (type === prefs.PREF_BOOL) saved[pref] = { type: "bool", value: prefs.getBoolPref(pref) };
    else if (type === prefs.PREF_INT) saved[pref] = { type: "int", value: prefs.getIntPref(pref) };
    else if (type === prefs.PREF_STRING) {
      saved[pref] = { type: "string", value: prefs.getStringPref(pref) };
    }
  }
  setPref(PREF_TOR_SAVED, JSON.stringify(saved));
}

function restoreTorPrefs() {
  const saved = readSavedTorPrefs() ?? {};
  const { prefs } = Services;
  for (const [pref] of TOR_PROXY_PREFS) {
    const entry = saved[pref];
    if (!entry) {
      prefs.clearUserPref(pref);
      continue;
    }
    // Already validated to really be its declared type; no coercion,
    // so a stored "false" can never restore as true
    setPref(pref, entry.value);
  }
  prefs.clearUserPref(PREF_TOR_SAVED);
}

// Every window runs this, which is harmless because the state is shared
// through prefs. Tor off only restores when Tor was actually applied before
// (active marker or saved values); otherwise the user's own proxy/WebRTC
// prefs are left untouched.
function syncTorProxy() {
  const action = torSyncAction({
    enabled: isTorEnabled(),
    active: readPref(PREF_TOR_ACTIVE, "bool", false),
    hasSaved: readSavedTorPrefs() !== null,
  });
  if (action === "noop") return;
  if (action === "restore") {
    restoreTorPrefs();
    Services.prefs.clearUserPref(PREF_TOR_ACTIVE);
    return;
  }
  if (action === "enable") {
    // No-op when saved values already exist (Tor left on across a restart, or
    // applied by a version without the active marker): the current values are
    // Tor's, not the user's, and must not overwrite the saved ones.
    saveTorPrefs();
    setPref(PREF_TOR_ACTIVE, true);
  }
  for (const [pref, value] of TOR_PROXY_PREFS) setPref(pref, value);
}

// Undoes changes made in Settings or about:config while the mode is on. Equal values
// never notify, so this settles.
function enforceTorProxy() {
  if (isTorEnabled()) syncTorProxy();
}

// Outlasts the entrances in sherry-tabs.css. Late removal is harmless, early would cut
// them short.
const TAB_SWITCH_CLEANUP_MS = 500;

// Marks the window while the tabs change sides, so only a switch animates and not a
// new window. The keyframes have no fill mode and are named per direction: they end at
// the resting style whatever happens here, and a toggle midway starts the other ones.
function createTabSwitchMarker(win, root) {
  let current = root.getAttribute("data-sherry-tab-layout");
  let timer = 0;
  const clear = () => {
    win.clearTimeout(timer);
    root.removeAttribute("data-sherry-tab-switching");
  };
  const mark = (layout) => {
    if (layout === current) return;
    current = layout;
    win.clearTimeout(timer);
    root.setAttribute("data-sherry-tab-switching", layout);
    timer = win.setTimeout(clear, TAB_SWITCH_CLEANUP_MS);
  };
  return { mark, clear };
}

function readPrefs() {
  const vertical = readPref(
    PREF_VERTICAL_TABS,
    "bool",
    SHERRY_DEFAULT_PREFS.tabLayout === "vertical",
  );
  return {
    theme: readPref(PREF_THEME, "string", SHERRY_DEFAULT_PREFS.theme),
    blurEnabled: readPref(PREF_BLUR, "bool", SHERRY_DEFAULT_PREFS.blurEnabled),
    blurIntensity: readPref(PREF_BLUR_INTENSITY, "int", SHERRY_DEFAULT_PREFS.blurIntensity),
    blurOpacity: readPref(PREF_BLUR_OPACITY, "int", SHERRY_DEFAULT_PREFS.blurOpacity),
    tabLayout: vertical ? "vertical" : "horizontal",
  };
}

export function bootstrapSherry(win = window) {
  // Registers the network observers once per process; later windows reuse it.
  ensurePrivacyService();
  const root = win.document.documentElement;
  const sync = () => {
    applySherryPrefs(root, readPrefs());
    const theme = root.getAttribute("data-sherry-theme");
    // Popups and prefers-color-scheme rules ignore the root's color-scheme; they
    // follow this meta, which LightweightThemeConsumer creates and rewrites
    const meta = win.document.getElementById("color-scheme-meta");
    if (meta) meta.content = theme === "system" ? "light dark" : theme;
  };

  // Attribute -> pref. Equal values never write, so this cannot loop with sync().
  const layoutObserver = new win.MutationObserver(() => {
    const layout = root.getAttribute("data-sherry-tab-layout");
    if (layout !== "vertical" && layout !== "horizontal") return;
    tabSwitch.mark(layout);
    if (layout !== readPrefs().tabLayout) {
      Services.prefs.setBoolPref(PREF_VERTICAL_TABS, layout === "vertical");
    }
  });

  sync();
  const tabSwitch = createTabSwitchMarker(win, root);
  for (const pref of OBSERVED_PREFS) Services.prefs.addObserver(pref, sync);
  // Restores saved values if Tor was turned off while the browser was closed,
  // and enforces the proxy when it is on.
  syncTorProxy();
  Services.prefs.addObserver(PREF_TOR, syncTorProxy);
  for (const [pref] of TOR_PROXY_PREFS) Services.prefs.addObserver(pref, enforceTorProxy);
  win.addEventListener("windowlwthemeupdate", sync);
  layoutObserver.observe(root, { attributeFilter: ["data-sherry-tab-layout"] });
  const detachFocusTracker = attachFocusModalityTracker(win);

  // The pref service outlives the window and would otherwise keep it alive
  const teardown = () => {
    for (const pref of OBSERVED_PREFS) Services.prefs.removeObserver(pref, sync);
    Services.prefs.removeObserver(PREF_TOR, syncTorProxy);
    for (const [pref] of TOR_PROXY_PREFS) Services.prefs.removeObserver(pref, enforceTorProxy);
    win.removeEventListener("windowlwthemeupdate", sync);
    layoutObserver.disconnect();
    tabSwitch.clear();
    detachFocusTracker();
  };
  win.addEventListener("unload", teardown, { once: true });
  return teardown;
}

bootstrapSherry();
