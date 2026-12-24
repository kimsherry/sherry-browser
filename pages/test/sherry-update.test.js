import { expect, test } from "bun:test";
import branding from "../../branding/sherry/branding.json";
import {
  SHERRY_VERSION,
  getAvailableUpdate,
  isNewerVersion,
} from "../../chrome/scripts/sherry-update.mjs";

const NOW = Date.UTC(2027, 0, 1);
const HOUR = 60 * 60 * 1000;
const NEWER = "v999.0.0";

function fakePrefs(values = {}) {
  const get = (name, fallback) => values[name] ?? fallback;
  const set = (name, value) => (values[name] = value);
  return {
    values,
    getBoolPref: get,
    getIntPref: get,
    getStringPref: get,
    setIntPref: set,
    setStringPref: set,
    clearUserPref: (name) => delete values[name],
  };
}

function fakeRequest(respond) {
  const request = async (...args) => {
    request.calls.push(args);
    return respond();
  };
  request.calls = [];
  return request;
}

const release = (tag_name) => fakeRequest(() => Response.json({ tag_name }));

test("version matches branding.json", () => {
  expect(branding.version).toBe(SHERRY_VERSION);
});

test.each([
  ["v0.1.0", "v0.1.0", false],
  ["v0.2.0", "v0.1.0", true],
  ["v0.1.1", "v0.1.0", true],
  ["0.1.10", "v0.1.9", true],
  ["v0.9.9", "v1.0.0", false],
  ["nightly", "v0.1.0", false],
  ["v0.2", "v0.1.0", false],
  ["v0.2.0-beta.1", "v0.1.0", false],
  ["v0.2.0/../x", "v0.1.0", false],
  ["", "v0.1.0", false],
  [undefined, "v0.1.0", false],
])("%p newer than %p: %p", (latest, current, expected) => {
  expect(isNewerVersion(latest, current)).toBe(expected);
});

test("reports a newer release from one anonymous GET", async () => {
  const request = release(NEWER);
  expect(await getAvailableUpdate({ prefs: fakePrefs(), request, now: NOW })).toEqual({
    version: "999.0.0",
    url: `https://github.com/kimsherry/sherry-browser/releases/tag/${NEWER}`,
  });
  const [[url, init]] = request.calls;
  expect(url).toBe("https://api.github.com/repos/kimsherry/sherry-browser/releases/latest");
  expect(init).toMatchObject({ credentials: "omit", cache: "no-store" });
  expect(init.method).toBeUndefined();
});

test.each([{ "sherry.tor.enabled": true }, { "sherry.updates.check.enabled": false }])(
  "skipped with %p, even with a cached update",
  async (values) => {
    const prefs = fakePrefs({ ...values, "sherry.updates.latestTag": NEWER });
    const before = { ...prefs.values };
    const request = release(NEWER);
    expect(await getAvailableUpdate({ prefs, request, now: NOW })).toBeNull();
    expect(request.calls).toHaveLength(0);
    expect(prefs.values).toEqual(before);
  },
);

test("checks once every 24 hours and uses the cached tag in between", async () => {
  const prefs = fakePrefs();
  const request = release(NEWER);
  const check = (now) => getAvailableUpdate({ prefs, request, now });
  await check(NOW);
  expect(await check(NOW + 23 * HOUR)).not.toBeNull();
  expect(request.calls).toHaveLength(1);
  await check(NOW + 24 * HOUR);
  expect(request.calls).toHaveLength(2);
});

test.each([
  ["404", () => new Response("{}", { status: 404 })],
  ["bad JSON", () => new Response("<html>")],
  ["invalid tag", () => Response.json({ tag_name: "nightly" })],
  ["network error", () => Promise.reject(new TypeError("NetworkError"))],
])("silent and throttled after %s", async (_name, respond) => {
  const prefs = fakePrefs();
  const request = fakeRequest(respond);
  expect(await getAvailableUpdate({ prefs, request, now: NOW })).toBeNull();
  expect(await getAvailableUpdate({ prefs, request, now: NOW + HOUR })).toBeNull();
  expect(request.calls).toHaveLength(1);
});

const forced = (prefs, request) => getAvailableUpdate({ force: true, prefs, request, now: NOW });

test("force asks again within 24 hours, even with the daily check off", async () => {
  const prefs = fakePrefs({
    "sherry.updates.check.enabled": false,
    "sherry.updates.lastCheck": NOW / 1000,
  });
  const request = release(NEWER);
  expect(await forced(prefs, request)).toEqual({
    status: "available",
    version: "999.0.0",
    url: `https://github.com/kimsherry/sherry-browser/releases/tag/${NEWER}`,
  });
  await forced(prefs, request);
  expect(request.calls).toHaveLength(2);
  expect(request.calls[0][1]).toMatchObject({ credentials: "omit", cache: "no-store" });
});

test("force reports the installed version as the latest", async () => {
  expect(await forced(fakePrefs(), release(`v${SHERRY_VERSION}`))).toEqual({
    status: "latest",
    version: SHERRY_VERSION,
  });
});

test("force sends nothing in Tor mode", async () => {
  const prefs = fakePrefs({ "sherry.tor.enabled": true, "sherry.updates.latestTag": NEWER });
  const before = { ...prefs.values };
  const request = release(NEWER);
  expect(await forced(prefs, request)).toEqual({ status: "tor" });
  expect(request.calls).toHaveLength(0);
  expect(prefs.values).toEqual(before);
});

test("force reports Tor mode turned on during the request", async () => {
  const prefs = fakePrefs();
  const request = fakeRequest(() => {
    prefs.values["sherry.tor.enabled"] = true;
    return Response.json({ tag_name: NEWER });
  });
  expect(await forced(prefs, request)).toEqual({ status: "tor" });
});

test.each([
  ["404", () => new Response("{}", { status: 404 })],
  ["rate limit", () => new Response("{}", { status: 403 })],
  ["invalid tag", () => Response.json({ tag_name: "nightly" })],
  ["network error", () => Promise.reject(new TypeError("NetworkError"))],
])("force reports an error after %s, not a cached tag", async (_name, respond) => {
  const prefs = fakePrefs({ "sherry.updates.latestTag": NEWER });
  expect(await forced(prefs, fakeRequest(respond))).toEqual({ status: "error" });
});
