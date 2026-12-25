import { expect, test } from "bun:test";
import {
  COOKIE_BLOCK_DOMAINS,
  DEFAULT_BLOCK_THRESHOLD,
  createTrackerState,
  getAction,
  getStats,
  normalizeHost,
  parseTrackerState,
  pruneState,
  recordBlocked,
  recordRequest,
  scoreDomain,
  serializeTrackerState,
  setAllowed,
  shouldBlock,
} from "../../chrome/scripts/sherry-trackers.mjs";

const NOW = Date.UTC(2027, 0, 1);

test("normalizeHost lowercases, trims and drops www and a trailing dot", () => {
  expect(normalizeHost("  WWW.Example.COM. ")).toBe("example.com");
  expect(normalizeHost("cdn.example.com")).toBe("cdn.example.com");
  expect(normalizeHost(null)).toBe("");
});

test("recordRequest ignores first-party and empty hosts", () => {
  const state = createTrackerState();
  expect(recordRequest(state, { firstParty: "example.com", thirdParty: "example.com" })).toBeNull();
  expect(recordRequest(state, { firstParty: "", thirdParty: "tracker.test" })).toBeNull();
  expect(recordRequest(state, { firstParty: "example.com", thirdParty: "" })).toBeNull();
  expect(Object.keys(state.domains)).toHaveLength(0);
});

test("recordRequest learns sites, cookies and storage", () => {
  const state = createTrackerState();
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "tracker.test",
    cookies: true,
    now: NOW,
  });
  recordRequest(state, { firstParty: "a.test", thirdParty: "tracker.test", now: NOW + 1 });
  recordRequest(state, {
    firstParty: "b.test",
    thirdParty: "tracker.test",
    storage: true,
    now: NOW + 2,
  });

  const entry = state.domains["tracker.test"];
  expect(entry.sites).toEqual(["a.test", "b.test"]);
  expect(entry.cookies).toBe(true);
  expect(entry.storage).toBe(true);
  expect(entry.lastSeen).toBe(NOW + 2);
  expect(scoreDomain(entry)).toBe(4);
});

test("three first-party sites make a tracker", () => {
  const state = createTrackerState();
  for (const site of ["a.test", "b.test", "c.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: "tracker.test", now: NOW });
  }
  expect(scoreDomain(state.domains["tracker.test"])).toBe(3);
  expect(getAction(state, "tracker.test")).toBe("block");
  expect(shouldBlock(state, "tracker.test")).toBe(true);
});

test("two sites plus cookies make a tracker", () => {
  const state = createTrackerState();
  recordRequest(state, { firstParty: "a.test", thirdParty: "tracker.test", cookies: true });
  recordRequest(state, { firstParty: "b.test", thirdParty: "tracker.test" });
  expect(getAction(state, "tracker.test")).toBe("block");
});

test("one site plus cookies and storage makes a tracker", () => {
  const state = createTrackerState();
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "tracker.test",
    cookies: true,
    storage: true,
  });
  expect(getAction(state, "tracker.test")).toBe("block");
});

test("a domain below the threshold is allowed", () => {
  const state = createTrackerState();
  recordRequest(state, { firstParty: "a.test", thirdParty: "tracker.test", cookies: true });
  expect(scoreDomain(state.domains["tracker.test"])).toBe(2);
  expect(getAction(state, "tracker.test")).toBe("allow");
  expect(getAction(state, "unknown.test")).toBe("allow");
});

test("yellowlisted CDNs are cookie-blocked instead of blocked", () => {
  const state = createTrackerState();
  const cdn = [...COOKIE_BLOCK_DOMAINS][0];
  for (const site of ["a.test", "b.test", "c.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: cdn });
  }
  expect(getAction(state, cdn)).toBe("cookieblock");
  expect(shouldBlock(state, cdn)).toBe(false);
});

test("setAllowed overrides the heuristic", () => {
  const state = createTrackerState();
  for (const site of ["a.test", "b.test", "c.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: "tracker.test" });
  }
  setAllowed(state, "tracker.test", true);
  expect(getAction(state, "tracker.test")).toBe("allow");
  setAllowed(state, "tracker.test", false);
  expect(getAction(state, "tracker.test")).toBe("block");
});

test("recordBlocked counts requests and per-domain blocks", () => {
  const state = createTrackerState();
  recordRequest(state, { firstParty: "a.test", thirdParty: "tracker.test" });
  recordBlocked(state, "tracker.test");
  recordBlocked(state, "tracker.test");
  recordBlocked(state, "cdn.test", { cookieBlocked: true });
  expect(state.blockedRequests).toBe(2);
  expect(state.cookieBlockedRequests).toBe(1);
  expect(state.domains["tracker.test"].blocked).toBe(2);
});

test("serialize and parse round-trip", () => {
  const state = createTrackerState();
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "tracker.test",
    cookies: true,
    now: NOW,
  });
  recordBlocked(state, "tracker.test");
  const parsed = parseTrackerState(serializeTrackerState(state));
  expect(parsed).toEqual(state);
});

test.each(["", "not json", "{}", '{"version":99,"domains":{}}', "null"])(
  "parseTrackerState returns a fresh state for %p",
  (json) => {
    expect(parseTrackerState(json)).toEqual(createTrackerState());
  },
);

test("parseTrackerState sanitizes entries", () => {
  const parsed = parseTrackerState(
    JSON.stringify({
      version: 1,
      domains: {
        "WWW.Tracker.test": {
          sites: ["a.test", "a.test", ""],
          cookies: 1,
          storage: 0,
          allowed: "yes",
          lastSeen: "bad",
          blocked: -3,
        },
      },
      blockedRequests: -1,
    }),
  );
  expect(parsed.domains["tracker.test"]).toEqual({
    sites: ["a.test"],
    cookies: true,
    storage: false,
    allowed: true,
    lastSeen: 0,
    blocked: 0,
  });
  expect(parsed.blockedRequests).toBe(0);
});

test("pruneState drops stale domains but keeps allowed ones", () => {
  const state = createTrackerState();
  recordRequest(state, { firstParty: "a.test", thirdParty: "old.test", now: NOW });
  recordRequest(state, { firstParty: "a.test", thirdParty: "new.test", now: NOW + 1000 });
  recordRequest(state, { firstParty: "a.test", thirdParty: "kept.test", now: NOW });
  setAllowed(state, "kept.test", true);

  pruneState(state, { now: NOW + 1000, maxAgeMs: 500 });
  expect(Object.keys(state.domains).sort()).toEqual(["kept.test", "new.test"]);
});

test("getStats summarizes domains and actions", () => {
  const state = createTrackerState();
  for (const site of ["a.test", "b.test", "c.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: "tracker.test" });
  }
  recordRequest(state, { firstParty: "a.test", thirdParty: "cdn.test", cookies: true });
  recordBlocked(state, "tracker.test");
  recordBlocked(state, "cdn.test", { cookieBlocked: true });

  expect(getStats(state)).toEqual({
    domains: 2,
    trackers: 1,
    blockedDomains: 1,
    cookieBlockedDomains: 0,
    blockedRequests: 1,
    cookieBlockedRequests: 1,
  });
  expect(DEFAULT_BLOCK_THRESHOLD).toBe(3);
});
