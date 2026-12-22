/**
 * Sherry Browser Chrome Preferences Helper
 * Manages theme, blur toggle, and tab layout switching.
 */

export const SHERRY_THEMES = ["dark", "light", "system"];

export const SHERRY_DEFAULT_PREFS = Object.freeze({
  theme: "dark", // "dark" | "light" | "system"
  tabLayout: "vertical", // "vertical" | "horizontal"
  blurEnabled: true,
});

export function applySherryPrefs(root = document.documentElement, prefs = {}) {
  const next = { ...SHERRY_DEFAULT_PREFS, ...prefs };

  const theme = SHERRY_THEMES.includes(next.theme) ? next.theme : "dark";
  root.setAttribute("data-sherry-theme", theme);

  const layout = next.tabLayout === "horizontal" ? "horizontal" : "vertical";
  root.setAttribute("data-sherry-tab-layout", layout);

  root.setAttribute("data-sherry-blur", String(Boolean(next.blurEnabled)));

  return next;
}

export function attachFocusModalityTracker(target = window) {
  const root = target.document?.documentElement;
  if (!root) return () => {};

  const onPointer = () => root.setAttribute("data-focus-modality", "pointer");
  const onKey = (event) => {
    if (event.key === "Tab" || event.key.startsWith("Arrow")) {
      root.setAttribute("data-focus-modality", "keyboard");
    }
  };

  target.addEventListener("pointerdown", onPointer, true);
  target.addEventListener("keydown", onKey, true);

  return () => {
    target.removeEventListener("pointerdown", onPointer, true);
    target.removeEventListener("keydown", onKey, true);
  };
}
