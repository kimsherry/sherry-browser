import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  BLUR_INTENSITY_RANGE,
  BLUR_OPACITY_RANGE,
  applySherryPrefs,
  clampRange,
  sanitizeSavedTorPrefs,
} from "../../chrome/scripts/sherry-prefs.mjs";

const root = path.resolve(import.meta.dir, "../..");

function sherryPrefs(file) {
  const text = readFileSync(path.join(root, file), "utf8");
  const start = text.indexOf("/* Sherry chrome");
  // Without this, a renamed/removed marker in both files makes slice(-1)
  // yield no prefs on either side and the comparison passes vacuously.
  expect(start, `${file} is missing the "/* Sherry chrome" marker`).toBeGreaterThanOrEqual(0);
  const prefs = text
    .slice(start)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("pref(") || line.startsWith("sticky_pref("));
  expect(prefs.length, `${file} has no Sherry prefs after the marker`).toBeGreaterThan(0);
  return prefs;
}

test("prefs.js and firefox-branding.js carry the same Sherry prefs", () => {
  expect(sherryPrefs("branding/sherry/prefs.js")).toEqual(
    sherryPrefs("branding/sherry/pref/firefox-branding.js"),
  );
});

test("clampRange keeps hand-edited pref values inside their range for display", () => {
  expect(clampRange(999, BLUR_INTENSITY_RANGE, 26)).toBe(BLUR_INTENSITY_RANGE.max);
  expect(clampRange(-5, BLUR_INTENSITY_RANGE, 26)).toBe(BLUR_INTENSITY_RANGE.min);
  expect(clampRange(20, BLUR_INTENSITY_RANGE, 26)).toBe(20);
  expect(clampRange(999, BLUR_OPACITY_RANGE, 72)).toBe(BLUR_OPACITY_RANGE.max);
  expect(clampRange("not a number", BLUR_OPACITY_RANGE, 72)).toBe(72);
  expect(clampRange(undefined, BLUR_OPACITY_RANGE, 72)).toBe(72);
});

// A root stand-in: attributes, inline custom properties and a manual frame
// clock, so the one-frame transition suppression can be stepped by hand
function fakeRoot({ lightSystem = false } = {}) {
  const attrs = new Map();
  const props = new Map();
  const frames = new Map();
  let nextFrame = 1;
  const view = {
    matchMedia: () => ({ matches: lightSystem }),
    requestAnimationFrame: (callback) => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  return {
    ownerDocument: { defaultView: view },
    getAttribute: (name) => attrs.get(name) ?? null,
    setAttribute: (name, value) => attrs.set(name, value),
    removeAttribute: (name) => attrs.delete(name),
    style: {
      getPropertyValue: (name) => props.get(name) ?? "",
      setProperty: (name, value) => props.set(name, value),
    },
    runFrames() {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback();
    },
    pendingFrames: () => frames.size,
  };
}

test("applySherryPrefs suppresses transitions for one frame on theme/glass changes", () => {
  const root = fakeRoot();
  applySherryPrefs(root, { theme: "dark", blurOpacity: 72 });
  expect(root.getAttribute("data-sherry-motion-suppressed")).toBe("");
  root.runFrames();
  expect(root.getAttribute("data-sherry-motion-suppressed")).toBeNull();

  // A slider drag: each step extends the suppression, one frame pending
  applySherryPrefs(root, { theme: "dark", blurOpacity: 80 });
  applySherryPrefs(root, { theme: "dark", blurOpacity: 90 });
  expect(root.getAttribute("data-sherry-motion-suppressed")).toBe("");
  expect(root.pendingFrames()).toBe(1);
  root.runFrames();
  expect(root.getAttribute("data-sherry-motion-suppressed")).toBeNull();

  // Re-applying the same visual prefs (a Tor toggle, say) suppresses nothing
  applySherryPrefs(root, { theme: "dark", blurOpacity: 90, torEnabled: true });
  expect(root.getAttribute("data-sherry-motion-suppressed")).toBeNull();
  expect(root.pendingFrames()).toBe(0);
});

test("backdrop blur turns off only when the resolved glass alpha reaches 0.95", () => {
  const light = fakeRoot();
  applySherryPrefs(light, { theme: "light", blurOpacity: 94 });
  expect(light.getAttribute("data-sherry-blur")).toBe("true");
  applySherryPrefs(light, { theme: "light", blurOpacity: 95 });
  expect(light.getAttribute("data-sherry-blur")).toBe("false");

  // Dark glass is a faint wash at any opacity, so the blur still earns its keep
  const dark = fakeRoot();
  applySherryPrefs(dark, { theme: "dark", blurOpacity: 100 });
  expect(dark.getAttribute("data-sherry-blur")).toBe("true");

  // "system" follows the OS scheme
  const systemLight = fakeRoot({ lightSystem: true });
  applySherryPrefs(systemLight, { theme: "system", blurOpacity: 100 });
  expect(systemLight.getAttribute("data-sherry-blur")).toBe("false");
  const systemDark = fakeRoot({ lightSystem: false });
  applySherryPrefs(systemDark, { theme: "system", blurOpacity: 100 });
  expect(systemDark.getAttribute("data-sherry-blur")).toBe("true");
});

test("clampRange falls back for null and other non-numbers, not to the minimum", () => {
  // Number(null), Number("") and Number(false) are 0: these used to
  // clamp to the range minimum instead of the fallback
  for (const value of [null, "", "   ", false, true, {}, [], Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(clampRange(value, BLUR_OPACITY_RANGE, 72)).toBe(72);
  }
  expect(clampRange("80", BLUR_OPACITY_RANGE, 72)).toBe(80);
  expect(clampRange(0, BLUR_INTENSITY_RANGE, 26)).toBe(0);
});

test("applySherryPrefs returns the normalized prefs it applied", () => {
  const root = fakeRoot();
  const applied = applySherryPrefs(root, {
    theme: "neon",
    tabLayout: "diagonal",
    blurEnabled: "false",
    blurIntensity: 999,
    blurOpacity: null,
    torEnabled: "false",
    updateCheckEnabled: 1,
  });
  expect(applied).toMatchObject({
    theme: "dark",
    tabLayout: "vertical",
    blurEnabled: false,
    blurIntensity: BLUR_INTENSITY_RANGE.max,
    blurOpacity: 72,
    torEnabled: false,
    updateCheckEnabled: false,
  });
  expect(root.getAttribute("data-sherry-theme")).toBe(applied.theme);
  expect(root.getAttribute("data-sherry-blur")).toBe("false");

  const good = applySherryPrefs(fakeRoot(), {
    theme: "light",
    tabLayout: "horizontal",
    blurEnabled: true,
    blurIntensity: 20,
    blurOpacity: 80,
    torEnabled: true,
  });
  expect(good).toMatchObject({
    theme: "light",
    tabLayout: "horizontal",
    blurEnabled: true,
    blurIntensity: 20,
    blurOpacity: 80,
    torEnabled: true,
    updateCheckEnabled: true,
  });
});

test("sanitizeSavedTorPrefs keeps only well-typed entries", () => {
  expect(
    sanitizeSavedTorPrefs({
      "network.proxy.socks": { type: "string", value: "proxy.example" },
      "network.proxy.socks_port": { type: "int", value: 1080 },
      "media.peerconnection.enabled": { type: "bool", value: true },
      // Wrong-typed values are dropped, never coerced: Boolean("false")
      // must not restore WebRTC as enabled
      "network.proxy.failover_direct": { type: "bool", value: "false" },
      "network.trr.mode": { type: "int", value: "5" },
      "network.proxy.http": { type: "string", value: { host: "x" } },
      "network.proxy.type": { type: "int", value: 1.5 },
      junk: "nope",
      alsoJunk: null,
    }),
  ).toEqual({
    "network.proxy.socks": { type: "string", value: "proxy.example" },
    "network.proxy.socks_port": { type: "int", value: 1080 },
    "media.peerconnection.enabled": { type: "bool", value: true },
  });
  for (const value of [null, undefined, "saved", 42, [], true]) {
    expect(sanitizeSavedTorPrefs(value)).toBeNull();
  }
  expect(sanitizeSavedTorPrefs({})).toEqual({});
});
