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

/**
 * What syncing Tor mode should do, given the user's toggle (sherry.tor.enabled),
 * whether Sherry has already applied the Tor proxy prefs (sherry.tor.active),
 * and whether pre-Tor user values are saved (sherry.tor.savedPrefs).
 *
 * Pure so it can be tested outside Gecko; sherry-bootstrap.mjs executes it.
 * The important case is "noop": Tor was never turned on, so the user's own
 * proxy/WebRTC prefs must not be touched. Restoring unconditionally cleared
 * them on every new window.
 */
export function torSyncAction({ enabled, active, hasSaved }) {
  // Strict booleans: a stray "false" string must not read as Tor on
  if (enabled === true) return active === true ? "enforce" : "enable";
  return active === true || hasSaved === true ? "restore" : "noop";
}

/**
 * Validates the saved pre-Tor pref values (sherry.tor.savedPrefs, a JSON
 * string in a pref anyone with about:config access can edit) before
 * bootstrap restores them into proxy/WebRTC prefs. Returns a plain
 * object of { pref: { type, value } } with values that really are the
 * declared type, or null when the stored value is not such an object
 * at all — which bootstrap treats as "nothing saved", never as values
 * to write. Entries of the wrong shape are dropped, so restore clears
 * those prefs instead of writing "[object Object]" as a proxy host or
 * Boolean("false") as a WebRTC switch.
 */
export function sanitizeSavedTorPrefs(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const saved = {};
  for (const [pref, entry] of Object.entries(value)) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.type === "bool" && typeof entry.value === "boolean") {
      saved[pref] = { type: "bool", value: entry.value };
    } else if (entry.type === "int" && Number.isInteger(entry.value)) {
      saved[pref] = { type: "int", value: entry.value };
    } else if (
      entry.type === "string" &&
      typeof entry.value === "string" &&
      entry.value.length <= 8192
    ) {
      saved[pref] = { type: "string", value: entry.value };
    }
  }
  return saved;
}

export const BLUR_INTENSITY_RANGE = Object.freeze({ min: 0, max: 48 });
export const BLUR_OPACITY_RANGE = Object.freeze({ min: 10, max: 100 });

/** A pref value inside its range: out-of-range values (blur 999) clamp to the
 * nearest end, non-numbers fall back. Display and rendering share this, so
 * the slider never shows a value the renderer is not using. Only real
 * numbers and numeric strings count: Number(null), Number("") and
 * Number(false) are all 0, which used to clamp a missing value to the
 * range minimum instead of the fallback. */
export function clampRange(value, { min, max }, fallback = min) {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

const clamp = clampRange;

// One pending "unsuppress" frame per root, so a slider drag keeps extending
// the suppression instead of letting an earlier frame lift it mid-drag
const motionSuppressionFrames = new WeakMap();

function rootView(root) {
  return root.ownerDocument?.defaultView ?? globalThis;
}

function suppressTransitionsForOneFrame(root) {
  const view = rootView(root);
  const requestFrame =
    view.requestAnimationFrame?.bind(view) ??
    ((callback) => view.setTimeout(callback, 0));
  const cancelFrame =
    view.cancelAnimationFrame?.bind(view) ?? view.clearTimeout?.bind(view);
  const pending = motionSuppressionFrames.get(root);
  if (pending !== undefined) cancelFrame?.(pending);
  root.setAttribute("data-sherry-motion-suppressed", "");
  const frame = requestFrame(() => {
    motionSuppressionFrames.delete(root);
    root.removeAttribute("data-sherry-motion-suppressed");
  });
  motionSuppressionFrames.set(root, frame);
}

export function applySherryPrefs(root = document.documentElement, prefs = {}) {
  const next = { ...SHERRY_DEFAULT_PREFS, ...prefs };

  const theme = SHERRY_THEMES.includes(next.theme) ? next.theme : "dark";
  const layout = next.tabLayout === "horizontal" ? "horizontal" : "vertical";

  const intensity = clamp(
    next.blurIntensity,
    BLUR_INTENSITY_RANGE,
    SHERRY_DEFAULT_PREFS.blurIntensity,
  );
  const opacity = clamp(next.blurOpacity, BLUR_OPACITY_RANGE, SHERRY_DEFAULT_PREFS.blurOpacity);

  // The glass tokens scale from the light alpha: in dark mode the same
  // opacity pref is a faint white wash (0.075 at the default), so it never
  // gets near opaque. Only a resolved-light surface at alpha >= 0.95 makes
  // the backdrop blur invisible work, and only then is it switched off.
  let resolvedLight = theme === "light";
  if (theme === "system") {
    try {
      resolvedLight = Boolean(
        rootView(root).matchMedia?.("(prefers-color-scheme: light)")?.matches,
      );
    } catch {
      resolvedLight = false;
    }
  }
  const glassAlpha = resolvedLight ? opacity / 100 : (opacity / 100 / 0.72) * 0.075;
  // Strict boolean, like every other switch here: "false" is not on.
  // A 0px blur would still cost a backdrop-filter layer
  const blurEnabled = next.blurEnabled === true;
  const blurOn = blurEnabled && intensity > 0 && glassAlpha < 0.95;

  // Theme and glass changes repaint every surface at once. Without this,
  // each element's own background/color transition runs (at three different
  // durations) while inherited text color snaps, and an opacity slider drag
  // restarts a 180ms transition on every input event, trailing the thumb.
  // Suppress transitions for the frame the new tokens land in; hover and
  // press feedback resume from the next frame.
  const visualChange =
    root.getAttribute("data-sherry-theme") !== theme ||
    root.getAttribute("data-sherry-blur") !== String(blurOn) ||
    root.style.getPropertyValue("--sherry-blur-radius") !== `${intensity}px` ||
    root.style.getPropertyValue("--sherry-glass-alpha") !== String(opacity / 100);
  if (visualChange) suppressTransitionsForOneFrame(root);

  root.setAttribute("data-sherry-theme", theme);
  root.setAttribute("data-sherry-tab-layout", layout);
  root.setAttribute("data-sherry-blur", String(blurOn));
  root.style.setProperty("--sherry-blur-radius", `${intensity}px`);
  root.style.setProperty("--sherry-glass-alpha", String(opacity / 100));

  // What was actually applied, normalized — not the raw input, whose
  // theme/layout/numbers/booleans may all have been corrected above.
  // A caller rendering from the return value must see the same prefs
  // the chrome is using.
  return {
    ...next,
    theme,
    tabLayout: layout,
    blurEnabled,
    blurIntensity: intensity,
    blurOpacity: opacity,
    torEnabled: next.torEnabled === true,
    updateCheckEnabled: next.updateCheckEnabled === true,
    trackersHeuristicEnabled: next.trackersHeuristicEnabled === true,
    cdnLocalEnabled: next.cdnLocalEnabled === true,
  };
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
