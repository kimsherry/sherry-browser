import { expect, test } from "bun:test";
import {
  ALLOWED_MAX_AGE_MULTIPLIER,
  COOKIE_BLOCK_DOMAINS,
  DEFAULT_BLOCK_THRESHOLD,
  MAX_ALLOWED_DOMAINS,
  MAX_DOMAINS,
  MAX_TRACKER_STATE_CHARS,
  createTrackerState,
  domainKey,
  getAction,
  getStats,
  isCookieBlockDomain,
  listTrackerDomains,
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

// Stands in for Gecko's nsIEffectiveTLDService: last two labels.
const baseDomain = (host) => host.split(".").slice(-2).join(".");

test("normalizeHost lowercases, trims and drops www and a trailing dot", () => {
  expect(normalizeHost("  WWW.Example.COM. ")).toBe("example.com");
  expect(normalizeHost("cdn.example.com")).toBe("cdn.example.com");
  expect(normalizeHost(null)).toBe("");
});

test("normalizeHost drops ports and every trailing dot", () => {
  expect(normalizeHost("example.com:8443")).toBe("example.com");
  expect(normalizeHost("WWW.Example.COM.:443")).toBe("example.com");
  expect(normalizeHost("example.com:8080.")).toBe("example.com");
  expect(normalizeHost("example.com...")).toBe("example.com");
  expect(normalizeHost("cdn.example.com..:80")).toBe("cdn.example.com");
  // IPv6 literals keep their colons; brackets and port come off.
  expect(normalizeHost("::1")).toBe("::1");
  expect(normalizeHost("[::1]:8080")).toBe("::1");
  // The same host with and without a port is one tracker entry.
  const state = createTrackerState();
  recordRequest(state, { firstParty: "a.test", thirdParty: "tracker.test:8443", now: NOW });
  recordRequest(state, { firstParty: "b.test", thirdParty: "tracker.test.", now: NOW });
  expect(Object.keys(state.domains)).toEqual(["tracker.test"]);
  expect(state.domains["tracker.test"].sites).toEqual(["a.test", "b.test"]);
});

test("recordRequest ignores first-party and empty hosts", () => {
  const state = createTrackerState();
  expect(recordRequest(state, { firstParty: "example.com", thirdParty: "example.com" })).toBeNull();
  expect(recordRequest(state, { firstParty: "", thirdParty: "tracker.test" })).toBeNull();
  expect(recordRequest(state, { firstParty: "example.com", thirdParty: "" })).toBeNull();
  expect(Object.keys(state.domains)).toHaveLength(0);
});

test("recordRequest learns sites and cookies", () => {
  const state = createTrackerState();
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "tracker.test",
    cookies: true,
    now: NOW,
  });
  recordRequest(state, { firstParty: "a.test", thirdParty: "tracker.test", now: NOW + 1 });
  recordRequest(state, { firstParty: "b.test", thirdParty: "tracker.test", now: NOW + 2 });

  const entry = state.domains["tracker.test"];
  expect(entry.sites).toEqual(["a.test", "b.test"]);
  expect(entry.cookies).toBe(true);
  expect(entry.lastSeen).toBe(NOW + 2);
  // 2 sites + cookies; storage is not scored (no production signal for it).
  expect(scoreDomain(entry)).toBe(3);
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

test("one site plus cookies is not yet a tracker", () => {
  const state = createTrackerState();
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "tracker.test",
    cookies: true,
  });
  expect(scoreDomain(state.domains["tracker.test"])).toBe(2);
  expect(getAction(state, "tracker.test")).toBe("allow");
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
  const parsed = parseTrackerState(serializeTrackerState(state), { now: NOW });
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
          storage: 1,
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
    // Strict booleans: 1 and "yes" in the file are corruption, not yes
    cookies: false,
    allowed: false,
    cookieBlockOnly: false,
    lastSeen: 0,
    allowedAt: 0,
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

test("domainKey uses the injected baseDomain and falls back to the host", () => {
  expect(domainKey("a.b.tracker.test", baseDomain)).toBe("tracker.test");
  expect(domainKey("a.b.tracker.test")).toBe("a.b.tracker.test");
  expect(domainKey("a.b.tracker.test", () => { throw new Error("no eTLD"); })).toBe(
    "a.b.tracker.test",
  );
  expect(domainKey("", baseDomain)).toBe("");
});

test("subdomain rotation does not dilute the score", () => {
  const state = createTrackerState();
  const sites = ["one.test", "two.test", "three.test"];
  sites.forEach((site, i) => {
    recordRequest(state, {
      firstParty: site,
      thirdParty: `rotate${i}.tracker.test`,
      baseDomain,
      now: NOW,
    });
  });
  expect(Object.keys(state.domains)).toEqual(["tracker.test"]);
  expect(scoreDomain(state.domains["tracker.test"])).toBe(3);
  expect(getAction(state, "rotate99.tracker.test", { baseDomain })).toBe("block");
  recordBlocked(state, "rotate99.tracker.test", { baseDomain });
  expect(state.domains["tracker.test"].blocked).toBe(1);
});

test("first-party subdomains count as one site", () => {
  const state = createTrackerState();
  recordRequest(state, { firstParty: "blog.news.test", thirdParty: "tracker.test", baseDomain });
  recordRequest(state, { firstParty: "www.news.test", thirdParty: "tracker.test", baseDomain });
  expect(state.domains["tracker.test"].sites).toEqual(["news.test"]);
  // Same registrable domain on both sides is first-party, not a tracker.
  expect(
    recordRequest(state, {
      firstParty: "news.test",
      thirdParty: "cdn.news.test",
      baseDomain,
    }),
  ).toBeNull();
});

test("isCookieBlockDomain matches subdomains, not lookalikes", () => {
  expect(isCookieBlockDomain("unpkg.com")).toBe(true);
  expect(isCookieBlockDomain("cdn.unpkg.com")).toBe(true);
  expect(isCookieBlockDomain("x.ajax.googleapis.com")).toBe(true);
  expect(isCookieBlockDomain("notunpkg.com")).toBe(false);
  expect(isCookieBlockDomain("unpkg.com.evil.test")).toBe(false);
  expect(isCookieBlockDomain("googleapis.com")).toBe(false);
  expect(isCookieBlockDomain("")).toBe(false);
});

test("yellowlist applies per host under one registrable domain", () => {
  const state = createTrackerState();
  for (const site of ["one.test", "two.test", "three.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: "ajax.googleapis.com", baseDomain });
  }
  expect(Object.keys(state.domains)).toEqual(["googleapis.com"]);
  expect(getAction(state, "ajax.googleapis.com", { baseDomain })).toBe("cookieblock");
  expect(getAction(state, "x.ajax.googleapis.com", { baseDomain })).toBe("cookieblock");
  // Same entry, non-yellowlisted host: blocked outright.
  expect(getAction(state, "maps.googleapis.com", { baseDomain })).toBe("block");
  expect(getStats(state).cookieBlockedDomains).toBe(1);

  // Once a non-yellowlisted host is seen, the entry no longer summarizes
  // as cookie-block-only.
  recordRequest(state, { firstParty: "one.test", thirdParty: "maps.googleapis.com", baseDomain });
  expect(getStats(state).cookieBlockedDomains).toBe(0);
  expect(getStats(state).blockedDomains).toBe(1);
});

test("setAllowed applies to the whole registrable domain", () => {
  const state = createTrackerState();
  for (const site of ["one.test", "two.test", "three.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: "a.tracker.test", baseDomain });
  }
  setAllowed(state, "b.tracker.test", true, { baseDomain });
  expect(getAction(state, "c.tracker.test", { baseDomain })).toBe("allow");
  setAllowed(state, "tracker.test", false, { baseDomain });
  expect(getAction(state, "c.tracker.test", { baseDomain })).toBe("block");
});

test("parseTrackerState migrates version 1 host keys to registrable domains", () => {
  const parsed = parseTrackerState(
    JSON.stringify({
      version: 1,
      domains: {
        "a.tracker.test": {
          sites: ["one.test"],
          cookies: true,
          storage: true,
          allowed: false,
          lastSeen: 10,
          blocked: 2,
        },
        "b.tracker.test": {
          sites: ["two.test", "one.test"],
          cookies: false,
          storage: false,
          allowed: true,
          lastSeen: 20,
          blocked: 3,
        },
        "ajax.googleapis.com": {
          sites: ["one.test", "two.test", "three.test"],
          cookies: false,
          lastSeen: 30,
          blocked: 0,
        },
      },
      blockedRequests: 7,
    }),
    { baseDomain },
  );
  expect(parsed.version).toBe(2);
  expect(Object.keys(parsed.domains).sort()).toEqual(["googleapis.com", "tracker.test"]);
  const merged = parsed.domains["tracker.test"];
  expect(merged.sites).toEqual(["one.test", "two.test"]);
  expect(merged.cookies).toBe(true);
  expect(merged.allowed).toBe(true);
  expect(merged.lastSeen).toBe(20);
  expect(merged.blocked).toBe(5);
  expect("storage" in merged).toBe(false);
  // 2 sites + cookies = 3; the migrated storage flag adds nothing.
  expect(scoreDomain(merged)).toBe(3);
  expect(parsed.domains["googleapis.com"].cookieBlockOnly).toBe(true);
  expect(parsed.blockedRequests).toBe(7);
});

test("listTrackerDomains lists blocked, cookie-blocked and allowed domains", () => {
  const state = createTrackerState();
  for (const site of ["one.test", "two.test", "three.test"]) {
    recordRequest(state, { firstParty: site, thirdParty: "tracker.test", baseDomain, now: NOW });
    recordRequest(state, {
      firstParty: site,
      thirdParty: "ajax.googleapis.com",
      baseDomain,
      now: NOW,
    });
    recordRequest(state, { firstParty: site, thirdParty: "allowed.test", baseDomain, now: NOW });
  }
  recordRequest(state, { firstParty: "one.test", thirdParty: "small.test", cookies: true });
  recordBlocked(state, "tracker.test", { baseDomain });
  recordBlocked(state, "tracker.test", { baseDomain });
  setAllowed(state, "allowed.test", true, { baseDomain });

  const list = listTrackerDomains(state);
  expect(list.map((entry) => [entry.domain, entry.action])).toEqual([
    ["tracker.test", "block"],
    ["allowed.test", "allow"],
    ["googleapis.com", "cookieblock"],
  ]);
  expect(list[0]).toMatchObject({ score: 3, blocked: 2, allowed: false, cookies: false });
  expect(list[0].sites).toEqual(["one.test", "two.test", "three.test"]);
  expect(list[1].allowed).toBe(true);
  expect(list[2].cookieBlockOnly).toBe(true);
});

test("pruneState eventually drops abandoned allowances but keeps recent ones", () => {
  const state = createTrackerState();
  const maxAgeMs = 1000;
  // Allowed long ago and never seen since: forgotten after the longer
  // allowed lifetime, not kept forever.
  setAllowed(state, "abandoned.test", true, { now: NOW });
  // Allowed at the same time but seen recently: still relevant.
  setAllowed(state, "seen.test", true, { now: NOW });
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "seen.test",
    now: NOW + maxAgeMs * ALLOWED_MAX_AGE_MULTIPLIER,
  });
  // Allowed recently, never requested: the allowance itself is fresh.
  const later = NOW + maxAgeMs * ALLOWED_MAX_AGE_MULTIPLIER + 1;
  setAllowed(state, "fresh.test", true, { now: later });

  pruneState(state, { now: later, maxAgeMs });
  expect(Object.keys(state.domains).sort()).toEqual(["fresh.test", "seen.test"]);

  // Un-allowing clears the stamp, so the entry ages like a learned one.
  setAllowed(state, "fresh.test", false, { now: later });
  expect(state.domains["fresh.test"].allowedAt).toBe(0);
});

test("parseTrackerState gives legacy allowances a grace period", () => {
  // Persisted before allowedAt existed: allowed, never seen, no stamp.
  const parsed = parseTrackerState(
    JSON.stringify({
      version: 2,
      domains: {
        "kept.test": { sites: [], cookies: false, allowed: true, lastSeen: 0, blocked: 0 },
      },
    }),
    { now: NOW },
  );
  expect(parsed.domains["kept.test"].allowedAt).toBe(NOW);
  pruneState(parsed, { now: NOW + 1000, maxAgeMs: 500 });
  expect(Object.keys(parsed.domains)).toEqual(["kept.test"]);
});

test("allowance and learned caps are separate: a full allowance bucket still learns", () => {
  const state = createTrackerState();
  for (let i = 0; i < MAX_DOMAINS; i++) {
    setAllowed(state, `allowed-${i}.test`, true, { now: NOW + i });
  }
  expect(Object.keys(state.domains)).toHaveLength(MAX_DOMAINS);

  // One more allowance evicts the oldest allowance, not nothing.
  setAllowed(state, "newest.test", true, { now: NOW + MAX_DOMAINS });
  expect(Object.keys(state.domains)).toHaveLength(MAX_DOMAINS);
  expect(state.domains["allowed-0.test"]).toBeUndefined();
  expect(state.domains["newest.test"].allowed).toBe(true);

  // A newly learned domain lands in its own bucket instead of being
  // evicted on arrival because every other entry is allowed.
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "learned.test",
    now: NOW + MAX_DOMAINS + 1,
  });
  expect(state.domains["learned.test"]).toBeDefined();
  expect(state.domains["newest.test"].allowed).toBe(true);
  expect(Object.keys(state.domains)).toHaveLength(MAX_ALLOWED_DOMAINS + 1);

  // And it keeps learning to a blocking score while allowances stay put.
  recordRequest(state, {
    firstParty: "b.test",
    thirdParty: "learned.test",
    cookies: true,
    now: NOW + MAX_DOMAINS + 2,
  });
  expect(getAction(state, "learned.test")).toBe("block");
});

test("the learned cap evicts the oldest learned entry, never an allowance", () => {
  const state = createTrackerState();
  setAllowed(state, "kept.test", true, { now: NOW });
  for (let i = 0; i < MAX_DOMAINS; i++) {
    recordRequest(state, {
      firstParty: "a.test",
      thirdParty: `learned-${i}.test`,
      now: NOW + i + 1,
    });
  }
  recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "newest-learned.test",
    now: NOW + MAX_DOMAINS + 1,
  });
  expect(state.domains["learned-0.test"]).toBeUndefined();
  expect(state.domains["newest-learned.test"]).toBeDefined();
  expect(state.domains["kept.test"].allowed).toBe(true);
});

test("dangerous keys are ordinary entries, not prototype pollution", () => {
  const state = createTrackerState();
  for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    const entry = recordRequest(state, {
      firstParty: "a.test",
      thirdParty: key,
      cookies: true,
      now: NOW,
    });
    expect(entry.sites).toEqual(["a.test"]);
    // Hosts are lowercased, so "toString" is stored as "tostring".
    expect(Object.hasOwn(state.domains, key.toLowerCase())).toBe(true);
    recordBlocked(state, key);
    expect(state.domains[key.toLowerCase()].blocked).toBe(1);
  }
  // Nothing leaked onto Object.prototype.
  expect({}.sites).toBeUndefined();
  expect({}.blocked).toBeUndefined();
  expect({}.cookies).toBeUndefined();
  expect(Object.getPrototypeOf(state.domains)).toBeNull();

  setAllowed(state, "__proto__", true, { now: NOW });
  expect(getAction(state, "__proto__")).toBe("allow");

  // Round-trip through JSON keeps the keys as data.
  const parsed = parseTrackerState(serializeTrackerState(state), { now: NOW });
  expect(Object.hasOwn(parsed.domains, "__proto__")).toBe(true);
  expect(parsed.domains["__proto__"].allowed).toBe(true);
  expect({}.allowed).toBeUndefined();
});

test("parseTrackerState does not pollute prototypes from crafted JSON", () => {
  const parsed = parseTrackerState(
    '{"version":2,"domains":{"__proto__":{"sites":["a.test"],"cookies":true,' +
      '"allowed":true,"lastSeen":1,"blocked":2},"constructor":{"sites":[],' +
      '"allowed":false,"lastSeen":1,"blocked":0}}}',
    { now: NOW },
  );
  expect(Object.hasOwn(parsed.domains, "__proto__")).toBe(true);
  expect(parsed.domains["__proto__"].blocked).toBe(2);
  expect({}.blocked).toBeUndefined();
  expect({}.sites).toBeUndefined();
});

test("a plain-object state handed in by a caller is made safe", () => {
  const state = { version: 2, domains: {}, blockedRequests: 0, cookieBlockedRequests: 0 };
  // Without the own-property guard this lookup returns Object.prototype
  // and recording would throw or mutate it.
  expect(getAction(state, "__proto__")).toBe("allow");
  recordBlocked(state, "__proto__");
  expect({}.blocked).toBeUndefined();
  const entry = recordRequest(state, {
    firstParty: "a.test",
    thirdParty: "__proto__",
    now: NOW,
  });
  expect(entry.sites).toEqual(["a.test"]);
  expect(Object.getPrototypeOf(state.domains)).toBeNull();
  expect({}.sites).toBeUndefined();
});

test("parseTrackerState rejects oversized or non-string state", () => {
  expect(parseTrackerState("x".repeat(MAX_TRACKER_STATE_CHARS + 1))).toEqual(
    createTrackerState(),
  );
  expect(parseTrackerState(null)).toEqual(createTrackerState());
  expect(parseTrackerState(42)).toEqual(createTrackerState());
  expect(parseTrackerState({ version: 2, domains: {} })).toEqual(createTrackerState());
});

test("future timestamps are clamped so entries can still age out", () => {
  const parsed = parseTrackerState(
    JSON.stringify({
      version: 2,
      domains: {
        "future.test": {
          sites: ["a.test"],
          cookies: true,
          allowed: true,
          lastSeen: NOW + 10 * 365 * 24 * 60 * 60 * 1000,
          allowedAt: NOW + 10 * 365 * 24 * 60 * 60 * 1000,
          blocked: 0,
        },
      },
    }),
    { now: NOW },
  );
  expect(parsed.domains["future.test"].lastSeen).toBe(NOW);
  expect(parsed.domains["future.test"].allowedAt).toBe(NOW);

  // Hand-built state with a future lastSeen: prune clamps, then ages it
  const state = createTrackerState();
  recordRequest(state, { firstParty: "a.test", thirdParty: "skewed.test", now: NOW });
  state.domains["skewed.test"].lastSeen = NOW + 10 * 365 * 24 * 60 * 60 * 1000;
  pruneState(state, { now: NOW, maxAgeMs: 1000 });
  expect(state.domains["skewed.test"].lastSeen).toBe(NOW);
  pruneState(state, { now: NOW + 1001, maxAgeMs: 1000 });
  expect(state.domains["skewed.test"]).toBeUndefined();
});

test('a string "false" never becomes an allowance', () => {
  const parsed = parseTrackerState(
    JSON.stringify({
      version: 2,
      domains: {
        "tracker.test": {
          sites: ["a.test", "b.test", "c.test"],
          cookies: "false",
          allowed: "false",
          lastSeen: NOW,
          blocked: 0,
        },
      },
    }),
    { now: NOW },
  );
  expect(parsed.domains["tracker.test"].allowed).toBe(false);
  expect(parsed.domains["tracker.test"].cookies).toBe(false);
  expect(getAction(parsed, "tracker.test")).toBe("block");

  const state = createTrackerState();
  setAllowed(state, "tracker.test", "false", { now: NOW });
  expect(state.domains["tracker.test"].allowed).toBe(false);
  setAllowed(state, "tracker.test", 1, { now: NOW });
  expect(state.domains["tracker.test"].allowed).toBe(false);
});
