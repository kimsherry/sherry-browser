import { expect, test } from "bun:test";
import { resolveLang, strings } from "../src/strings.js";

test("Korean and English strings have exactly the same keys", () => {
  expect(Object.keys(strings.ko).sort()).toEqual(Object.keys(strings.en).sort());
});

test("every string is non-empty, and formatters produce text", () => {
  for (const locale of Object.values(strings)) {
    for (const [key, value] of Object.entries(locale)) {
      if (typeof value === "function") {
        // Formatters take a count, a name, a version or a domain
        for (const arg of [0, 1, 100, "example.com"]) {
          expect(String(value(arg, 2)).length, `${key}(${arg})`).toBeGreaterThan(0);
        }
        expect(String(value(3, 2)).length, key).toBeGreaterThan(0);
      } else {
        expect(typeof value, key).toBe("string");
        expect(value.length, key).toBeGreaterThan(0);
      }
    }
  }
});

test("update states each have their own wording in both languages", () => {
  for (const locale of Object.values(strings)) {
    const wordings = new Set([
      locale.updateLatest("0.1.0"),
      locale.updateNone("0.1.0"),
      locale.updatePrerelease("0.2.0-beta.1"),
      locale.updateDisabled,
      locale.updateSkippedTor,
      locale.updateError,
    ]);
    expect(wordings.size).toBe(6);
    // A pre-release or no-release answer may arrive without a version
    expect(locale.updateNone(undefined).length).toBeGreaterThan(0);
    expect(locale.updatePrerelease(undefined).length).toBeGreaterThan(0);
  }
});

test("count formatters survive null, NaN and negative counts", () => {
  for (const locale of Object.values(strings)) {
    for (const bad of [null, undefined, NaN, Infinity, -5, "many"]) {
      expect(locale.trackersPrevented(bad)).toContain("0");
      expect(locale.trackersBlockedCount(bad)).toContain("0");
      expect(locale.learnedDomains(bad)).toContain("0");
      expect(locale.cdnServedCount(bad)).toContain("0");
      expect(locale.trackerDomainMeta(bad, bad)).toContain("0");
      expect(locale.favoritesLimit(bad)).toContain("0");
    }
    expect(locale.trackersPrevented(1)).toContain("1");
    expect(locale.trackersPrevented(1234)).toContain("1,234");
  }
});

test("resolveLang picks the first supported language by primary subtag", () => {
  expect(resolveLang(["ko-KR"])).toBe("ko");
  expect(resolveLang(["en-US", "ko"])).toBe("en");
  expect(resolveLang(["ja", "ko-KR", "en"])).toBe("ko");
  expect(resolveLang(["ja", "fr"])).toBe("en");
  expect(resolveLang([])).toBe("en");
  expect(resolveLang([undefined, null])).toBe("en");
  expect(resolveLang(undefined)).toBe("en");
});
