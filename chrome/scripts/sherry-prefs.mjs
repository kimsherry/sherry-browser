/**
 * Sherry Browser Chrome Preferences Helper
 * Manages theme, glass blur, and tab layout switching.
 */

export const SHERRY_THEMES = ["dark", "light", "system"];

export const SHERRY_DEFAULT_PREFS = Object.freeze({
  theme: "dark", // "dark" | "light" | "system"
  tabLayout: "vertical", // "vertical" | "horizontal"
  blurEnabled: true,
  blurIntensity: 26, // px
  blurOpacity: 72, // %
  torEnabled: false,
  updateCheckEnabled: true,
  trackersHeuristicEnabled: true,
  cdnLocalEnabled: true,
});

export const BLUR_INTENSITY_RANGE = Object.freeze({ min: 0, max: 48 });
export const BLUR_OPACITY_RANGE = Object.freeze({ min: 10, max: 100 });

const clamp = (value, { min, max }, fallback = min) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

export function applySherryPrefs(root = document.documentElement, prefs = {}) {
  const next = { ...SHERRY_DEFAULT_PREFS, ...prefs };

  const theme = SHERRY_THEMES.includes(next.theme) ? next.theme : "dark";
  root.setAttribute("data-sherry-theme", theme);

  const layout = next.tabLayout === "horizontal" ? "horizontal" : "vertical";
  root.setAttribute("data-sherry-tab-layout", layout);

  // A 0px blur would still cost a backdrop-filter layer
  const intensity = clamp(
    next.blurIntensity,
    BLUR_INTENSITY_RANGE,
    SHERRY_DEFAULT_PREFS.blurIntensity,
  );
  root.setAttribute("data-sherry-blur", String(Boolean(next.blurEnabled) && intensity > 0));
  root.style.setProperty("--sherry-blur-radius", `${intensity}px`);

  const opacity = clamp(next.blurOpacity, BLUR_OPACITY_RANGE, SHERRY_DEFAULT_PREFS.blurOpacity);
  root.style.setProperty("--sherry-glass-alpha", String(opacity / 100));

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
