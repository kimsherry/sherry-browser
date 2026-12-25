import { afterEach, beforeEach, expect, mock, test } from "bun:test";

let storedJson = "";
let readImpl = () => storedJson;
let writeImpl = async (json) => {
  storedJson = json;
};

mock.module("../src/firefox.js", () => ({
  readFavoritesJson: () => readImpl(),
  writeFavoritesJson: (json) => writeImpl(json),
}));

const {
  defaultName,
  loadFavorites,
  normalizeUrl,
  saveFavorites,
  toHref,
  watchFavorites,
} = await import("../src/favorites.js");

const originalDocument = globalThis.document;
const originalConsoleError = console.error;

beforeEach(() => {
  storedJson = "";
  readImpl = () => storedJson;
  writeImpl = async (json) => {
    storedJson = json;
  };
});

afterEach(() => {
  globalThis.document = originalDocument;
  console.error = originalConsoleError;
});

test("toHref prepends https:// unless an http(s) scheme is already present", () => {
  expect(toHref("example.com")).toBe("https://example.com");
  expect(toHref("example.com/path")).toBe("https://example.com/path");
  expect(toHref("http://example.com")).toBe("http://example.com");
  expect(toHref("https://example.com")).toBe("https://example.com");
  expect(toHref("HTTP://EXAMPLE.COM")).toBe("HTTP://EXAMPLE.COM");
  expect(toHref("HTTPS://EXAMPLE.COM")).toBe("HTTPS://EXAMPLE.COM");
});

test("normalizeUrl normalizes valid web URLs", () => {
  expect(normalizeUrl("example.com")).toBe("example.com");
  expect(normalizeUrl("  EXAMPLE.COM  ")).toBe("example.com");
  expect(normalizeUrl("HTTPS://EXAMPLE.COM/")).toBe("example.com");
  expect(normalizeUrl("http://EXAMPLE.COM/")).toBe("http://example.com");
  expect(normalizeUrl("https://example.com:443/")).toBe("example.com");
  expect(normalizeUrl("http://example.com:80/")).toBe("http://example.com");
  expect(normalizeUrl("https://example.com:8443/")).toBe("example.com:8443");
  expect(normalizeUrl("https://example.com/?")).toBe("example.com");
  expect(normalizeUrl("https://example.com/#")).toBe("example.com");
  expect(normalizeUrl("https://example.com/path/")).toBe("example.com/path/");
  expect(normalizeUrl("https://Example.COM/Path?a=1#h")).toBe("example.com/Path?a=1#h");
  expect(normalizeUrl("http://example.com/a/b/../c")).toBe("http://example.com/a/c");
  expect(normalizeUrl("localhost")).toBe("localhost");
  expect(normalizeUrl("localhost:3000")).toBe("localhost:3000");
  expect(normalizeUrl("localhost:3000/")).toBe("localhost:3000");
  expect(normalizeUrl("localhost:3000/foo?bar=1#baz")).toBe("localhost:3000/foo?bar=1#baz");
  expect(normalizeUrl("127.0.0.1:8080")).toBe("127.0.0.1:8080");
  expect(normalizeUrl("[::1]:3000")).toBe("[::1]:3000");
  expect(normalizeUrl("http://[::1]:3000/")).toBe("http://[::1]:3000");
  expect(normalizeUrl("https://[::1]:443/")).toBe("[::1]");
  expect(normalizeUrl("bücher.example")).toBe("xn--bcher-kva.example");
  expect(normalizeUrl("xn--bcher-kva.example")).toBe("xn--bcher-kva.example");
  expect(normalizeUrl("example.com.")).toBe("example.com.");
  expect(normalizeUrl("http://intranet")).toBe("http://intranet");
});

test("normalizeUrl rejects dangerous, invalid, non-string, and malformed inputs", () => {
  const rejected = [
    "",
    "   ",
    null,
    undefined,
    123,
    true,
    ["example.com"],
    { toString: () => "example.com" },
    "javascript:alert(1)",
    "javascript:123",
    "javascript:alert(1)//example.com",
    "data:text/html,<script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "mailto:a@b.com",
    "about:blank",
    "chrome://settings",
    "ftp://example.com",
    "http:example.com",
    "https:example.com",
    "user@example.com",
    "user:pass@example.com",
    "https://user:pass@example.com",
    "not a url",
    "foo",
    "example.com:99999",
    "example.com:abc",
    "256.256.256.256",
    ".",
    "..",
    "...",
    ".com",
    "example..com",
    "https://.",
    "https://..",
    "https:///",
  ];

  for (const input of rejected) {
    expect(normalizeUrl(input)).toBeNull();
  }
});

test("defaultName strips leading www. and preserves punycode, IP, and localhost hosts", () => {
  expect(defaultName("example.com")).toBe("example.com");
  expect(defaultName("www.example.com")).toBe("example.com");
  expect(defaultName("WWW.EXAMPLE.COM")).toBe("example.com");
  expect(defaultName("https://www.sub.example.com/a")).toBe("sub.example.com");
  expect(defaultName("www.www.example.com")).toBe("www.example.com");
  expect(defaultName("xn--bcher-kva.example")).toBe("xn--bcher-kva.example");
  expect(defaultName("127.0.0.1:8080")).toBe("127.0.0.1");
  expect(defaultName("[::1]:3000")).toBe("[::1]");
  expect(defaultName("localhost:3000")).toBe("localhost");
});

test("loadFavorites falls back to defaults for empty, corrupted, or blocked storage", () => {
  const defaults = loadFavorites();
  expect(defaults.length).toBeGreaterThan(0);
  expect(defaults.map((item) => item.url)).toContain("developer.apple.com");

  for (const raw of ["not json", "{bad", "null", "{}", "123", "[]", '[{"url":"javascript:1"}]']) {
    storedJson = raw;
    expect(loadFavorites()).toEqual(defaults);
  }

  readImpl = () => {
    throw new Error("storage blocked");
  };
  expect(loadFavorites()).toEqual(defaults);
});

test("loadFavorites normalizes, deduplicates, truncates names, sanitizes icons, and caps at 100", () => {
  const longName = "a".repeat(80);
  storedJson = JSON.stringify([
    null,
    { url: "javascript:alert(1)", name: "Bad" },
    { url: "HTTPS://EXAMPLE.COM/", name: "  First  ", icon: "code" },
    { url: "example.com", name: "Duplicate" },
    { url: "https://www.docs.example.com/guide", name: "   ", icon: 123 },
    { url: "long.example", name: longName, icon: "" },
    { url: "no-name.example", name: 42, icon: { bad: true } },
  ]);

  expect(loadFavorites()).toEqual([
    { name: "First", url: "example.com", icon: "code" },
    { name: "docs.example.com", url: "www.docs.example.com/guide", icon: undefined },
    { name: "a".repeat(60), url: "long.example", icon: undefined },
    { name: "no-name.example", url: "no-name.example", icon: undefined },
  ]);

  const many = Array.from({ length: 120 }, (_, i) => ({
    name: `Site ${i}`,
    url: `site-${i}.example`,
  }));
  storedJson = JSON.stringify(many);
  const loaded = loadFavorites();
  expect(loaded).toHaveLength(100);
  expect(loaded[0].url).toBe("site-0.example");
  expect(loaded[99].url).toBe("site-99.example");
});

test("saveFavorites writes JSON, restores defaults when empty, caps at 100, and catches write errors", async () => {
  const defaults = loadFavorites();

  const saved = saveFavorites([{ name: "Test", url: "test.example" }]);
  expect(saved).toEqual([{ name: "Test", url: "test.example" }]);
  expect(JSON.parse(storedJson)).toEqual([{ name: "Test", url: "test.example" }]);

  expect(saveFavorites([])).toEqual(defaults);
  expect(storedJson).toBe("");

  const many = Array.from({ length: 105 }, (_, i) => ({
    name: `Site ${i}`,
    url: `site-${i}.example`,
  }));
  const capped = saveFavorites(many);
  expect(capped).toHaveLength(100);
  expect(JSON.parse(storedJson)).toHaveLength(100);

  const errors = [];
  console.error = (err) => errors.push(err);
  const quotaError = new Error("QuotaExceededError");
  writeImpl = async () => {
    throw quotaError;
  };
  const fallback = saveFavorites([{ name: "Keep", url: "keep.example" }]);
  expect(fallback).toEqual([{ name: "Keep", url: "keep.example" }]);
  await Promise.resolve();
  expect(errors).toEqual([quotaError]);
});

test("watchFavorites notifies only when visible and stored favorites changed", () => {
  const listeners = new Map();
  globalThis.document = {
    visibilityState: "hidden",
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
  };

  storedJson = JSON.stringify([{ name: "One", url: "one.example" }]);
  loadFavorites();

  const updates = [];
  const stop = watchFavorites((favorites) => updates.push(favorites));
  const trigger = () => listeners.get("visibilitychange")?.();

  // Hidden tab does not trigger reload
  storedJson = JSON.stringify([{ name: "Two", url: "two.example" }]);
  trigger();
  expect(updates).toHaveLength(0);

  // Becoming visible with changed JSON notifies once
  globalThis.document.visibilityState = "visible";
  trigger();
  expect(updates).toEqual([[{ name: "Two", url: "two.example", icon: undefined }]]);

  // Same JSON does not notify again
  trigger();
  expect(updates).toHaveLength(1);

  // Blocked storage read does not trigger spurious notification
  readImpl = () => {
    throw new Error("blocked");
  };
  trigger();
  expect(updates).toHaveLength(1);

  // Cleanup removes listener
  stop();
  expect(listeners.has("visibilitychange")).toBe(false);
});
