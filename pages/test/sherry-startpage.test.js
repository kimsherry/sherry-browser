import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  MAX_FAVORITES_JSON_CHARS,
  allowAction,
  allowBurst,
  cachedQuery,
  clearCachedQuery,
  isValidFavoritesJson,
} from "../../chrome/scripts/sherry-startpage.mjs";

test("allowAction admits one call per interval per action", () => {
  const t0 = 1_000_000;
  expect(allowAction("test:open", 1000, t0)).toBe(true);
  expect(allowAction("test:open", 1000, t0 + 1)).toBe(false);
  expect(allowAction("test:open", 1000, t0 + 999)).toBe(false);
  // A refused call does not extend the window
  expect(allowAction("test:open", 1000, t0 + 1000)).toBe(true);
  // Other actions have their own budget
  expect(allowAction("test:other", 1000, t0 + 1000)).toBe(true);
  expect(allowAction("", 1000, t0)).toBe(false);
  expect(allowAction(undefined, 1000, t0)).toBe(false);
});

test("cachedQuery shares one answer per TTL and never caches failures", async () => {
  let calls = 0;
  const query = async () => ++calls;
  const t0 = 2_000_000;
  expect(await cachedQuery("test:stats", 5000, query, t0)).toBe(1);
  expect(await cachedQuery("test:stats", 5000, query, t0 + 4999)).toBe(1);
  expect(calls).toBe(1);
  expect(await cachedQuery("test:stats", 5000, query, t0 + 5000)).toBe(2);
  clearCachedQuery("test:stats");
  expect(await cachedQuery("test:stats", 5000, query, t0 + 5001)).toBe(3);

  let failures = 0;
  const failing = async () => {
    failures++;
    throw new Error("nope");
  };
  await expect(cachedQuery("test:fail", 5000, failing, t0)).rejects.toThrow("nope");
  await expect(cachedQuery("test:fail", 5000, failing, t0 + 1)).rejects.toThrow("nope");
  expect(failures).toBe(2);
});

test("isValidFavoritesJson caps size, count, fields and schemes", () => {
  expect(isValidFavoritesJson("[]")).toBe(true);
  expect(
    isValidFavoritesJson(
      JSON.stringify([
        { name: "Example", url: "example.com", icon: "code" },
        { name: "Local", url: "localhost:3000/app" },
        { name: "Plain HTTP", url: "http://example.com" },
      ]),
    ),
  ).toBe(true);

  expect(isValidFavoritesJson("")).toBe(false);
  expect(isValidFavoritesJson("not json")).toBe(false);
  expect(isValidFavoritesJson("{}")).toBe(false);
  expect(isValidFavoritesJson(null)).toBe(false);
  expect(isValidFavoritesJson(42)).toBe(false);
  expect(isValidFavoritesJson("x".repeat(MAX_FAVORITES_JSON_CHARS + 1))).toBe(false);
  expect(
    isValidFavoritesJson(
      JSON.stringify(Array.from({ length: 101 }, (_, i) => ({ url: `s${i}.example` }))),
    ),
  ).toBe(false);
  for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", ""]) {
    expect(isValidFavoritesJson(JSON.stringify([{ url }]))).toBe(false);
  }
  expect(isValidFavoritesJson(JSON.stringify([{ url: "example.com", name: "n".repeat(61) }]))).toBe(
    false,
  );
  expect(
    isValidFavoritesJson(JSON.stringify([{ url: `example.com/${"a".repeat(2048)}` }])),
  ).toBe(false);
  expect(isValidFavoritesJson(JSON.stringify([{ url: "example.com", icon: 7 }]))).toBe(false);
  expect(isValidFavoritesJson(JSON.stringify([null]))).toBe(false);
});

test("isValidFavoritesJson counts name graphemes, not UTF-16 code units", () => {
  const withName = (name) => JSON.stringify([{ name, url: "example.com" }]);
  // 31 emoji are 62 code units: the old code-unit cap rejected this name
  // even though the page's 60-grapheme cap allows it
  expect(isValidFavoritesJson(withName("😀".repeat(31)))).toBe(true);
  expect(isValidFavoritesJson(withName("😀".repeat(60)))).toBe(true);
  expect(isValidFavoritesJson(withName("😀".repeat(61)))).toBe(false);
  // One grapheme, many code points: 60 families fit the code-unit ceiling
  expect(isValidFavoritesJson(withName("👨‍👩‍👧‍👦".repeat(60)))).toBe(true);
  expect(isValidFavoritesJson(withName("👨‍👩‍👧‍👦".repeat(61)))).toBe(false);
  // A single grapheme cannot smuggle unbounded combining marks past storage
  expect(isValidFavoritesJson(withName(`e${"\u0301".repeat(3000)}`))).toBe(false);
});

test("isValidFavoritesJson rejects extra fields and scheme bypasses", () => {
  const one = (item) => JSON.stringify([item]);
  expect(isValidFavoritesJson(one({ url: "example.com", admin: true }))).toBe(false);
  expect(isValidFavoritesJson(one({ url: "example.com", name: "x", extra: "y" }))).toBe(false);
  for (const url of [
    " javascript:alert(1)",
    "\tjavascript:alert(1)",
    "java\tscript:alert(1)",
    "//evil.example",
    "\\\\evil.example",
    "example.com\\path",
    "https://user:pass@example.com",
    "user@example.com",
    "example.com:0",
    "example.com:99999",
    "foo",
    "exa_mple.com",
    "-example.com",
    "example..com",
    "https://",
  ]) {
    expect(isValidFavoritesJson(one({ url }))).toBe(false);
  }
  expect(isValidFavoritesJson(one({ url: "example.com", icon: "Code!" }))).toBe(false);
  expect(isValidFavoritesJson(one({ url: "example.com", icon: "" }))).toBe(false);
  // Stored forms the page actually produces still pass
  for (const url of [
    "example.com",
    "www.example.com/path?q=1#h",
    "http://intranet",
    "localhost:3000/app",
    "[::1]:3000",
    "127.0.0.1:8080",
    "xn--bcher-kva.example",
    "example.com:443",
    "http://example.com:443",
  ]) {
    expect(isValidFavoritesJson(one({ url }))).toBe(true);
  }
});

test("allowBurst admits a burst, then caps the sliding window", () => {
  const t0 = 3_000_000;
  // A run of legitimate toggles/edits goes through at once
  for (let i = 0; i < 30; i++) {
    expect(allowBurst("test:write", 30, 60_000, t0 + i)).toBe(true);
  }
  expect(allowBurst("test:write", 30, 60_000, t0 + 30)).toBe(false);
  // Refused calls do not extend the lockout: the window slides open
  // exactly one window after the first admitted call
  expect(allowBurst("test:write", 30, 60_000, t0 + 59_999)).toBe(false);
  expect(allowBurst("test:write", 30, 60_000, t0 + 60_000)).toBe(true);
  // Other actions have their own budget
  expect(allowBurst("test:other-write", 30, 60_000, t0)).toBe(true);
  // Clock moved back: stale future stamps do not lock the user out
  expect(allowBurst("test:write", 30, 60_000, t0 - 3_600_000)).toBe(true);
  expect(allowBurst("", 30, 60_000, t0)).toBe(false);
  expect(allowBurst("test:write", 0, 60_000, t0)).toBe(false);
  expect(allowBurst("test:write", 30, Number.NaN, t0)).toBe(false);
});

test("state-changing Start Page messages are burst-capped in the patches", () => {
  const root = path.resolve(import.meta.dir, "../..");
  const read = (file) => readFileSync(path.join(root, file), "utf8");
  expect(read("patches/0002-sherry-newtab.patch")).toContain(
    'allowBurst("Sherry:SetFavorites", 30, 60_000)',
  );
  expect(read("patches/0015-sherry-privacy-and-containers.patch")).toContain(
    'allowBurst("Sherry:SetTrackerAllowed", 30, 60_000)',
  );
});
