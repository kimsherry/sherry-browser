/**
 * Sherry Browser Chrome Bootstrap
 * Binds Firefox preferences to the data-sherry-* attributes of a browser window.
 * Imported into each browser window by patches/0001-load-sherry-chrome.patch.
 */

import {
  SHERRY_DEFAULT_PREFS,
  applySherryPrefs,
  attachFocusModalityTracker,
} from "./sherry-prefs.mjs";

const PREF_THEME = "sherry.theme";
const PREF_BLUR = "sherry.blur.enabled";
const PREF_BLUR_INTENSITY = "sherry.blur.intensity";
const PREF_BLUR_OPACITY = "sherry.blur.opacity";
const PREF_TOR = "sherry.tor.enabled";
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
  ["network.proxy.socks_remote_dns", true], // SOCKS4 only
  ["network.proxy.socks5_remote_dns", true],
  ["network.dns.blockDotOnion", false],
  // No direct connections for system requests, and nothing that outranks SOCKS
  ["network.proxy.failover_direct", false],
  ["network.proxy.allow_bypass", false],
  ["network.proxy.http", ""],
  ["network.proxy.ssl", ""],
  ["network.proxy.no_proxies_on", ""],
  ["network.proxy.type", 1], // last, once the address is in place
];

function isTorEnabled() {
  return Services.prefs.getBoolPref(PREF_TOR, SHERRY_DEFAULT_PREFS.torEnabled);
}

// Off goes back to Firefox's defaults: system proxy (type 5), WebRTC on. Every
// window runs this, which is harmless because the result is the same.
function syncTorProxy() {
  const { prefs } = Services;
  if (!isTorEnabled()) {
    for (const [pref] of TOR_PROXY_PREFS.toReversed()) prefs.clearUserPref(pref);
    return;
  }
  for (const [pref, value] of TOR_PROXY_PREFS) {
    if (typeof value === "boolean") prefs.setBoolPref(pref, value);
    else if (typeof value === "number") prefs.setIntPref(pref, value);
    else prefs.setStringPref(pref, value);
  }
}

// Undoes changes made in Settings or about:config while the mode is on. Equal values
// never notify, so this settles. Off must leave the user's own proxy alone.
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
  const { prefs } = Services;
  const vertical = prefs.getBoolPref(
    PREF_VERTICAL_TABS,
    SHERRY_DEFAULT_PREFS.tabLayout === "vertical",
  );
  return {
    theme: prefs.getStringPref(PREF_THEME, SHERRY_DEFAULT_PREFS.theme),
    blurEnabled: prefs.getBoolPref(PREF_BLUR, SHERRY_DEFAULT_PREFS.blurEnabled),
    blurIntensity: prefs.getIntPref(PREF_BLUR_INTENSITY, SHERRY_DEFAULT_PREFS.blurIntensity),
    blurOpacity: prefs.getIntPref(PREF_BLUR_OPACITY, SHERRY_DEFAULT_PREFS.blurOpacity),
    tabLayout: vertical ? "vertical" : "horizontal",
  };
}

export function bootstrapSherry(win = window) {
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
  // At startup only when on: off must not reset a proxy set in Settings
  enforceTorProxy();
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
