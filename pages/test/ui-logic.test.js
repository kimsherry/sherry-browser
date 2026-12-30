import { expect, mock, test } from "bun:test";

// address.js reaches favorites.js, which reaches the Firefox bridge; the
// pure logic under test never calls it
mock.module("../src/firefox.js", () => ({
  readFavoritesJson: () => "",
  writeFavoritesJson: async () => {},
}));

const { makeTabId, resolveAddressInput } = await import("../src/address.js");
const { decodePunycodeLabel, displayHost, firstGrapheme, truncateGraphemes } =
  await import("../src/display-text.js");
const {
  PREVIEW_PRIVACY_STATS,
  PREVIEW_TRACKERS_BLOCKED,
  PREVIEW_TRACKER_DOMAINS,
  previewTrackerDomains,
} = await import("../src/preview-data.js");

test("truncateGraphemes caps by grapheme, never splitting emoji or marks", () => {
  expect(truncateGraphemes("hello", 60)).toBe("hello");
  expect(truncateGraphemes("hello", 3)).toBe("hel");
  expect(truncateGraphemes("😀".repeat(70), 60)).toBe("😀".repeat(60));
  const family = "👨‍👩‍👧‍👦";
  expect(truncateGraphemes(family.repeat(3), 2)).toBe(family.repeat(2));
  expect(truncateGraphemes("🇰🇷🇯🇵🇺🇸", 2)).toBe("🇰🇷🇯🇵");
  expect(truncateGraphemes("e\u0301".repeat(3), 2)).toBe("e\u0301".repeat(2));
  expect(truncateGraphemes("", 60)).toBe("");
  expect(truncateGraphemes(null, 60)).toBe("");
  expect(truncateGraphemes("hello", 0)).toBe("");
});

test("firstGrapheme returns a whole grapheme or empty string", () => {
  expect(firstGrapheme("Apple")).toBe("A");
  expect(firstGrapheme("👨‍👩‍👧‍👦 family")).toBe("👨‍👩‍👧‍👦");
  expect(firstGrapheme("")).toBe("");
  expect(firstGrapheme(undefined)).toBe("");
});

test("displayHost decodes IDN punycode labels and leaves other hosts alone", () => {
  expect(displayHost("xn--bcher-kva.example")).toBe("bücher.example");
  expect(displayHost("www.xn--mnchen-3ya.de")).toBe("www.münchen.de");
  expect(displayHost("xn--3e0bk47br7k.example")).toBe("한국어.example");
  expect(displayHost("example.com")).toBe("example.com");
  expect(displayHost("127.0.0.1")).toBe("127.0.0.1");
  expect(displayHost("[::1]")).toBe("[::1]");
  expect(displayHost("")).toBe("");
  expect(displayHost(null)).toBe("");
});

test("decodePunycodeLabel rejects invalid or unsafe labels", () => {
  expect(decodePunycodeLabel("example")).toBeNull();
  expect(decodePunycodeLabel("xn--")).toBeNull();
  expect(decodePunycodeLabel("xn--!!!")).toBeNull();
  expect(decodePunycodeLabel("xn--bcher-kva")).toBe("bücher");
  expect(decodePunycodeLabel(null)).toBeNull();
  // Invalid labels display as stored, not as a half-decoded spoof
  expect(displayHost("xn--!!!.example")).toBe("xn--!!!.example");
});

test("resolveAddressInput navigates to domains, normalized", () => {
  expect(resolveAddressInput("example.com")).toEqual({
    url: "example.com",
    title: "example.com",
    icon: "article",
    isSearch: false,
  });
  expect(resolveAddressInput("  HTTPS://WWW.Example.COM/Path  ")).toEqual({
    url: "www.example.com/Path",
    title: "example.com/Path",
    icon: "article",
    isSearch: false,
  });
  expect(resolveAddressInput("localhost:3000/dev")?.url).toBe("localhost:3000/dev");
  // IDN input stores punycode, titles readable
  const idn = resolveAddressInput("bücher.example");
  expect(idn.url).toBe("xn--bcher-kva.example");
  expect(idn.title).toBe("bücher.example");
});

test("resolveAddressInput searches for anything that is not an address", () => {
  for (const input of ["hello world", "example.com recipes", "foo", "javascript:alert(1)"]) {
    const resolved = resolveAddressInput(input);
    expect(resolved.isSearch).toBe(true);
    expect(resolved.url).toBe(`duckduckgo.com/?q=${encodeURIComponent(input)}`);
    expect(resolved.title).toBe(input);
    expect(resolved.icon).toBe("search");
  }
  expect(resolveAddressInput("")).toBeNull();
  expect(resolveAddressInput("   ")).toBeNull();
  expect(resolveAddressInput(null)).toBeNull();
});

test("resolveAddressInput keeps internal about: pages internal", () => {
  expect(resolveAddressInput("about:newtab")).toEqual({
    url: "about:newtab",
    title: "Sherry",
    icon: "compass",
    isSearch: false,
  });
  expect(resolveAddressInput("about:protections")?.icon).toBe("shield");
});

test("makeTabId never repeats, even in a tight loop", () => {
  const ids = new Set(Array.from({ length: 1000 }, () => makeTabId()));
  expect(ids.size).toBe(1000);
  for (const id of ids) expect(id.startsWith("tab-")).toBe(true);
});

test("preview privacy numbers agree with the preview tracker domains", () => {
  const blocked = PREVIEW_TRACKER_DOMAINS.reduce((sum, entry) => sum + entry.blocked, 0);
  expect(PREVIEW_PRIVACY_STATS.blockedRequests).toBe(blocked);
  expect(PREVIEW_TRACKERS_BLOCKED).toBe(blocked);
  expect(PREVIEW_PRIVACY_STATS.trackers).toBe(
    PREVIEW_TRACKER_DOMAINS.filter((entry) => entry.action !== "allow").length,
  );
  // Each preview gets its own copy to toggle
  const copy = previewTrackerDomains();
  copy[0].allowed = true;
  expect(PREVIEW_TRACKER_DOMAINS[0].allowed).toBe(false);
});
