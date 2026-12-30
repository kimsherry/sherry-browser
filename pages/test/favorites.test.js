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
  MAX_FAVORITES,
  defaultName,
  favoriteUrlKey,
  favoritesStorageCorrupt,
  loadFavorites,
  normalizeUrl,
  readLatestFavorites,
  sanitizeFavorites,
  saveFavorites,
  toHref,
  watchFavorites,
} = await import("../src/favorites.js");

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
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
  globalThis.window = originalWindow;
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
  expect(normalizeUrl("example.com.")).toBe("example.com");
  expect(normalizeUrl("https://example.com./path")).toBe("example.com/path");
  expect(normalizeUrl("http://intranet")).toBe("http://intranet");
  // Hyphens inside a label, punycode, and the port/label limits are fine
  expect(normalizeUrl("my-site.example-domain.com")).toBe("my-site.example-domain.com");
  expect(normalizeUrl("a.example")).toBe("a.example");
  expect(normalizeUrl("example.com:65535")).toBe("example.com:65535");
  expect(normalizeUrl("localhost:1")).toBe("localhost:1");
  expect(normalizeUrl(`${"a".repeat(63)}.example`)).toBe(`${"a".repeat(63)}.example`);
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
    // Whitespace/control characters in or around the host: the parser
    // would strip or encode them into a different address than typed
    "exa mple.com",
    "example .com",
    "https://exa mple.com",
    "exa\tmple.com",
    "exa\nmple.com",
    "example.com/pa th",
    "example.com/?q=a b",
    // Labels DNS does not allow, though the URL parser keeps them
    "-example.com",
    "example-.com",
    "example.-com",
    "example.com-",
    "https://-example.com",
    "http://-intranet",
    "exa_mple.com",
    "_example.com",
    "example.c_m",
    `${"a".repeat(64)}.example`,
    // Port 0, however it is padded
    "localhost:0",
    "example.com:0",
    "https://example.com:0",
    "example.com:00",
    "http://example.com:000/",
    "[::1]:0",
  ];

  for (const input of rejected) {
    expect(normalizeUrl(input)).toBeNull();
  }
  expect(normalizeUrl(`example.com/${"a".repeat(2048)}`)).toBeNull();
});

test("defaultName strips leading www., decodes IDN punycode, and preserves IP and localhost hosts", () => {
  expect(defaultName("example.com")).toBe("example.com");
  expect(defaultName("www.example.com")).toBe("example.com");
  expect(defaultName("WWW.EXAMPLE.COM")).toBe("example.com");
  expect(defaultName("https://www.sub.example.com/a")).toBe("sub.example.com");
  expect(defaultName("www.www.example.com")).toBe("www.example.com");
  expect(defaultName("xn--bcher-kva.example")).toBe("bücher.example");
  expect(defaultName("www.xn--3e0bk47br7k.example")).toBe("한국어.example");
  expect(defaultName("127.0.0.1:8080")).toBe("127.0.0.1");
  expect(defaultName("[::1]:3000")).toBe("[::1]");
  expect(defaultName("localhost:3000")).toBe("localhost");
});

test("loadFavorites shows defaults only when nothing is stored yet", () => {
  const defaults = loadFavorites();
  expect(defaults.length).toBeGreaterThan(0);
  expect(defaults.map((item) => item.url)).toContain("developer.apple.com");
  expect(favoritesStorageCorrupt()).toBe(false);

  // Corrupted storage must not resurrect the defaults: the user may have
  // deleted them, and a later save would write them over the real list.
  // It loads empty and flags itself so the page can warn.
  for (const raw of ["not json", "{bad", "null", "{}", "123", '"example.com"', "true"]) {
    storedJson = raw;
    expect(loadFavorites()).toEqual([]);
    expect(favoritesStorageCorrupt()).toBe(true);
    expect(readLatestFavorites()).toEqual([]);
  }

  // An explicitly saved empty list stays empty: deleting every favorite
  // must not resurrect the defaults on the next load
  storedJson = "[]";
  expect(loadFavorites()).toEqual([]);
  expect(favoritesStorageCorrupt()).toBe(false);
  storedJson = '[{"url":"javascript:1"}]';
  expect(loadFavorites()).toEqual([]);
  expect(favoritesStorageCorrupt()).toBe(false);

  readImpl = () => {
    throw new Error("storage blocked");
  };
  expect(loadFavorites()).toEqual(defaults);
  expect(favoritesStorageCorrupt()).toBe(false);
  // ...but a merge against storage can tell blocked apart from empty
  expect(readLatestFavorites()).toBeNull();
});

test("adding after corrupt storage saves only the new favorite, never the defaults", async () => {
  storedJson = "{corrupt";
  const loaded = loadFavorites();
  expect(loaded).toEqual([]);
  expect(favoritesStorageCorrupt()).toBe(true);

  // The merge a save performs starts from the empty corrupt list
  const latest = readLatestFavorites();
  await saveFavorites([...latest, { name: "Mine", url: "mine.example" }]);
  expect(JSON.parse(storedJson)).toEqual([{ name: "Mine", url: "mine.example" }]);
  expect(favoritesStorageCorrupt()).toBe(false);
  expect(loadFavorites()).toEqual([{ name: "Mine", url: "mine.example", icon: undefined }]);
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

test("saveFavorites sanitizes, writes JSON, keeps empty empty, caps, and rejects on write errors", async () => {
  const saved = await saveFavorites([{ name: "Test", url: "test.example" }]);
  expect(saved).toEqual([{ name: "Test", url: "test.example", icon: undefined }]);
  expect(JSON.parse(storedJson)).toEqual([{ name: "Test", url: "test.example" }]);

  // Deleting everything stores "[]", and loading it back stays empty
  expect(await saveFavorites([])).toEqual([]);
  expect(storedJson).toBe("[]");
  expect(loadFavorites()).toEqual([]);

  // saveFavorites itself normalizes and validates: dangerous schemes and
  // semantic duplicates never reach storage, whatever the caller passes
  const cleaned = await saveFavorites([
    { name: "Bad", url: "javascript:alert(1)" },
    { name: "Data", url: "data:text/html,<script>" },
    { name: "  First  ", url: "HTTPS://WWW.EXAMPLE.COM./" },
    { name: "Dupe", url: "http://example.com" },
    { url: "docs.example/guide/", icon: "not-an-icon" },
    null,
    "example.com",
  ]);
  expect(cleaned).toEqual([
    { name: "First", url: "www.example.com", icon: undefined },
    { name: "docs.example", url: "docs.example/guide/", icon: undefined },
  ]);
  expect(JSON.parse(storedJson)).toEqual([
    { name: "First", url: "www.example.com" },
    { name: "docs.example", url: "docs.example/guide/" },
  ]);

  const many = Array.from({ length: MAX_FAVORITES + 5 }, (_, i) => ({
    name: `Site ${i}`,
    url: `site-${i}.example`,
  }));
  const capped = await saveFavorites(many);
  expect(capped).toHaveLength(MAX_FAVORITES);
  expect(JSON.parse(storedJson)).toHaveLength(MAX_FAVORITES);

  const quotaError = new Error("QuotaExceededError");
  writeImpl = async () => {
    throw quotaError;
  };
  await expect(saveFavorites([{ name: "Keep", url: "keep.example" }])).rejects.toBe(quotaError);
  // The stored list is untouched, so the caller can roll its UI back to it
  expect(JSON.parse(storedJson)).toHaveLength(MAX_FAVORITES);
});

test("favoriteUrlKey treats www/bare, http/https, trailing dot and friends as one site", () => {
  const same = [
    "example.com",
    "www.example.com",
    "https://example.com/",
    "http://www.example.com",
    "example.com.",
    "https://example.com:443",
    "http://example.com:80/",
    "EXAMPLE.COM",
    "example.com/#section",
  ];
  for (const url of same) expect(favoriteUrlKey(url)).toBe(favoriteUrlKey("example.com"));

  expect(favoriteUrlKey("example.com/path/")).toBe(favoriteUrlKey("www.example.com/path"));
  expect(favoriteUrlKey("example.com/?b=2&a=1")).toBe(favoriteUrlKey("example.com/?a=1&b=2"));
  expect(favoriteUrlKey("example.com:8443")).not.toBe(favoriteUrlKey("example.com"));
  expect(favoriteUrlKey("sub.example.com")).not.toBe(favoriteUrlKey("example.com"));
  expect(favoriteUrlKey("example.com/other")).not.toBe(favoriteUrlKey("example.com/path"));
  expect(favoriteUrlKey("javascript:alert(1)")).toBeNull();
});

test("loadFavorites drops semantic duplicates already in storage", () => {
  storedJson = JSON.stringify([
    { name: "One", url: "www.example.com" },
    { name: "Two", url: "http://example.com." },
    { name: "Three", url: "example.com/path" },
  ]);
  expect(loadFavorites().map((item) => item.name)).toEqual(["One", "Three"]);
  expect(sanitizeFavorites("not a list")).toEqual([]);
});

test("watchFavorites notifies on visibility and on storage events from other tabs", () => {
  const listeners = new Map();
  const windowListeners = new Map();
  globalThis.document = {
    visibilityState: "hidden",
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
  };
  globalThis.window = {
    addEventListener: (type, fn) => windowListeners.set(type, fn),
    removeEventListener: (type, fn) => {
      if (windowListeners.get(type) === fn) windowListeners.delete(type);
    },
  };

  storedJson = JSON.stringify([{ name: "One", url: "one.example" }]);
  loadFavorites();

  const updates = [];
  const metas = [];
  const stop = watchFavorites((favorites, meta) => {
    updates.push(favorites);
    metas.push(meta);
  });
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

  // Another tab deleting everything is a change, to an empty list
  storedJson = "[]";
  trigger();
  expect(updates[updates.length - 1]).toEqual([]);

  // Blocked storage read does not trigger spurious notification
  readImpl = () => {
    throw new Error("blocked");
  };
  trigger();
  expect(updates).toHaveLength(2);

  // Corrupt storage in another tab empties the list and says so, rather
  // than resurrecting the defaults
  readImpl = () => storedJson;
  storedJson = "not json";
  trigger();
  expect(updates[updates.length - 1]).toEqual([]);
  expect(metas[metas.length - 1]).toEqual({ corrupt: true });
  expect(metas[0]).toEqual({ corrupt: false });

  // A storage event for the favorites key (another preview window wrote
  // the list) notifies immediately, even while this tab is hidden; other
  // keys are ignored
  globalThis.document.visibilityState = "hidden";
  storedJson = JSON.stringify([{ name: "Three", url: "three.example" }]);
  windowListeners.get("storage")?.({ key: "unrelated" });
  expect(updates[updates.length - 1]).toEqual([]);
  windowListeners.get("storage")?.({ key: "sherry.favorites" });
  expect(updates[updates.length - 1]).toEqual([
    { name: "Three", url: "three.example", icon: undefined },
  ]);
  // Clearing storage wholesale (key null) also re-reads
  storedJson = "[]";
  windowListeners.get("storage")?.({ key: null });
  expect(updates[updates.length - 1]).toEqual([]);

  // Cleanup removes both listeners
  stop();
  expect(listeners.has("visibilitychange")).toBe(false);
  expect(windowListeners.has("storage")).toBe(false);
});

test("sanitizeFavorites caps names at 60 graphemes without splitting emoji", () => {
  const family = "👨‍👩‍👧‍👦"; // one grapheme, many code points
  const [emoji, families, combining] = sanitizeFavorites([
    { name: "😀".repeat(70), url: "emoji.example" },
    { name: family.repeat(70), url: "family.example" },
    { name: "e\u0301".repeat(70), url: "combining.example" },
  ]);
  expect(emoji.name).toBe("😀".repeat(60));
  expect(families.name).toBe(family.repeat(60));
  expect(combining.name).toBe("e\u0301".repeat(60));
  // No lone surrogate can survive the cap
  for (const fav of [emoji, families, combining]) {
    expect(fav.name.isWellFormed()).toBe(true);
  }
});

test("sanitizeFavorites shows IDN hosts decoded and drops unknown icons", () => {
  const [decoded, legacy, chosen] = sanitizeFavorites([
    { url: "xn--bcher-kva.example", icon: "not-an-icon" },
    // A name saved by an older build: the punycode host itself
    { name: "xn--bcher-kva.example", url: "xn--bcher-kva.example/path" },
    { name: "My Books", url: "xn--mnchen-3ya.example", icon: "book" },
  ]);
  expect(decoded).toEqual({
    name: "bücher.example",
    url: "xn--bcher-kva.example",
    icon: undefined,
  });
  expect(legacy.name).toBe("bücher.example");
  expect(chosen).toEqual({ name: "My Books", url: "xn--mnchen-3ya.example", icon: "book" });
});

test("normalizeUrl caps the stored, percent-encoded length at 2048", () => {
  // Exactly at the cap in stored form: accepted
  expect(normalizeUrl(`example.com/${"a".repeat(2036)}`)).toHaveLength(2048);
  expect(normalizeUrl(`example.com/${"a".repeat(2037)}`)).toBeNull();
  // Short as typed, over the cap once encoded (é is %C3%A9, 6 chars):
  // the input-length check alone used to let this through to a save the
  // parent-side guard then rejected whole
  const typed = `example.com/${"é".repeat(340)}`;
  expect(typed.length).toBeLessThan(2048);
  expect(normalizeUrl(typed)).toBeNull();
  expect(normalizeUrl(`example.com/${"é".repeat(339)}`)).not.toBeNull();
  // Backslash and protocol-relative forms the parser would reinterpret
  expect(normalizeUrl("//evil.example")).toBeNull();
  expect(normalizeUrl("\\\\evil.example")).toBeNull();
  expect(normalizeUrl("example.com\\path")).toBeNull();
});

test("an emoji name the page allows also passes the parent-side guard", async () => {
  const { isValidFavoritesJson, MAX_FAVORITE_NAME_GRAPHEMES, MAX_FAVORITE_URL_LENGTH } =
    await import("../../chrome/scripts/sherry-startpage.mjs");
  const { MAX_FAVORITE_NAME_GRAPHEMES: pageGraphemes, MAX_FAVORITE_URL_LENGTH: pageUrl } =
    await import("../src/favorites.js");
  expect(pageGraphemes).toBe(MAX_FAVORITE_NAME_GRAPHEMES);
  expect(pageUrl).toBe(MAX_FAVORITE_URL_LENGTH);

  // 31 emoji: within the 60-grapheme cap, over the old 60-code-unit guard
  await saveFavorites([{ name: "😀".repeat(31), url: "emoji.example" }]);
  expect(JSON.parse(storedJson)[0].name).toBe("😀".repeat(31));
  expect(isValidFavoritesJson(storedJson)).toBe(true);

  await saveFavorites([{ name: "👨‍👩‍👧‍👦".repeat(60), url: "family.example" }]);
  expect(isValidFavoritesJson(storedJson)).toBe(true);

  // Combining-mark pile-up: capped by code units, never stored empty,
  // and whatever sanitize produced passes the guard
  const [capped] = sanitizeFavorites([
    { name: `e${"\u0301".repeat(5000)}`, url: "marks.example" },
  ]);
  expect(capped.name.length).toBeLessThanOrEqual(2048);
  expect(capped.name).not.toBe("");
  expect(isValidFavoritesJson(JSON.stringify([capped]))).toBe(true);
});

test("favoriteUrlKey keeps non-default ports distinct per scheme", () => {
  // 443 is https's default, not http's: a different origin, a different key
  expect(favoriteUrlKey("http://example.com:443")).not.toBe(favoriteUrlKey("example.com"));
  expect(favoriteUrlKey("https://example.com:80")).not.toBe(favoriteUrlKey("example.com"));
  expect(favoriteUrlKey("http://example.com:80")).toBe(favoriteUrlKey("example.com"));
  expect(favoriteUrlKey("https://example.com:443")).toBe(favoriteUrlKey("example.com"));
  // Encoded separators in a value are not parameter separators
  expect(favoriteUrlKey("example.com/?a=b%26c=d")).not.toBe(
    favoriteUrlKey("example.com/?a=b&c=d"),
  );
});
