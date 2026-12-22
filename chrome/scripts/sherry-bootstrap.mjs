/**
 * Sherry Browser Chrome Bootstrap
 * Binds Firefox preferences to the data-sherry-* attributes of a browser window.
 * Load from browser.xhtml as <html:script type="module">, next to sherry-prefs.mjs.
 */

import {
  SHERRY_DEFAULT_PREFS,
  applySherryPrefs,
  attachFocusModalityTracker,
} from "./sherry-prefs.mjs";

const PREF_THEME = "sherry.theme";
const PREF_BLUR = "sherry.blur.enabled";
const PREF_VERTICAL_TABS = "sidebar.verticalTabs";
const OBSERVED_PREFS = [PREF_THEME, PREF_BLUR, PREF_VERTICAL_TABS];

function readPrefs() {
  const { prefs } = Services;
  const vertical = prefs.getBoolPref(
    PREF_VERTICAL_TABS,
    SHERRY_DEFAULT_PREFS.tabLayout === "vertical",
  );
  return {
    theme: prefs.getStringPref(PREF_THEME, SHERRY_DEFAULT_PREFS.theme),
    blurEnabled: prefs.getBoolPref(PREF_BLUR, SHERRY_DEFAULT_PREFS.blurEnabled),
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
    if (layout !== readPrefs().tabLayout) {
      Services.prefs.setBoolPref(PREF_VERTICAL_TABS, layout === "vertical");
    }
  });

  sync();
  for (const pref of OBSERVED_PREFS) Services.prefs.addObserver(pref, sync);
  win.addEventListener("windowlwthemeupdate", sync);
  layoutObserver.observe(root, { attributeFilter: ["data-sherry-tab-layout"] });
  const detachFocusTracker = attachFocusModalityTracker(win);

  // The pref service outlives the window and would otherwise keep it alive
  const teardown = () => {
    for (const pref of OBSERVED_PREFS) Services.prefs.removeObserver(pref, sync);
    win.removeEventListener("windowlwthemeupdate", sync);
    layoutObserver.disconnect();
    detachFocusTracker();
  };
  win.addEventListener("unload", teardown, { once: true });
  return teardown;
}

bootstrapSherry();
