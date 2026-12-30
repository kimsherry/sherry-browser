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
  ["v0.2.0/../x", "v0.1.0", false],
  // Four-part versions, with and without the v prefix
  ["v1.2.3.4", "v1.2.3", true],
  ["1.2.3.4", "v1.2.3.3", true],
  ["v1.2.3", "v1.2.3.0", false],
  ["v1.2.3.0", "v1.2.3", false],
  ["V0.2.0", "v0.1.0", true],
  // Pre-releases sort before their release but after older releases
  ["v0.2.0-beta.1", "v0.1.0", true],
  ["v1.0.0-beta.1", "v1.0.0", false],
  ["v1.0.0", "v1.0.0-beta.1", true],
  ["v1.0.0-beta.2", "v1.0.0-beta.10", false],
  ["v1.0.0-beta.10", "v1.0.0-beta.2", true],
  ["v1.0.0-alpha", "v1.0.0-alpha.1", false],
  ["v1.0.0-alpha.1", "v1.0.0-alpha.beta", false],
  ["v1.0.0-rc.1+build.5", "v1.0.0-beta.1", true],
  ["v1.0.0+build.5", "v1.0.0", false],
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
  ["bad JSON", () => new Response("<html>")],
  ["invalid tag", () => Response.json({ tag_name: "nightly" })],
  ["network error", () => Promise.reject(new TypeError("NetworkError"))],
])("silent after %s, retried after an hour instead of a day", async (_name, respond) => {
  const prefs = fakePrefs();
  const request = fakeRequest(respond);
  expect(await getAvailableUpdate({ prefs, request, now: NOW })).toBeNull();
  // Still throttled shortly after, so offline new tabs do not each ask GitHub
  expect(await getAvailableUpdate({ prefs, request, now: NOW + HOUR / 2 })).toBeNull();
  expect(request.calls).toHaveLength(1);
  // But the failure must not block retries for the full 24 hours
  expect(await getAvailableUpdate({ prefs, request, now: NOW + HOUR })).toBeNull();
  expect(request.calls).toHaveLength(2);
});

test("a failed check succeeds on the hourly retry", async () => {
  const prefs = fakePrefs();
  let online = false;
  const request = fakeRequest(() =>
    online ? Response.json({ tag_name: NEWER }) : Promise.reject(new TypeError("NetworkError")),
  );
  expect(await getAvailableUpdate({ prefs, request, now: NOW })).toBeNull();
  online = true;
  expect(await getAvailableUpdate({ prefs, request, now: NOW + HOUR })).toEqual({
    version: "999.0.0",
    url: `https://github.com/kimsherry/sherry-browser/releases/tag/${NEWER}`,
  });
  expect(request.calls).toHaveLength(2);
});

test.each([
  ["404, no releases yet", () => new Response("{}", { status: 404 })],
  ["pre-release tag", () => Response.json({ tag_name: "v999.0.0-beta.1" })],
  [
    "pre-release flag",
    () => Response.json({ tag_name: NEWER, prerelease: true }),
  ],
])("silent and throttled for a day after %s", async (_name, respond) => {
  const prefs = fakePrefs({ "sherry.updates.latestTag": NEWER });
  const request = fakeRequest(respond);
  // No stable release: the cached tag stops being offered
  expect(await getAvailableUpdate({ prefs, request, now: NOW })).toBeNull();
  expect(prefs.values["sherry.updates.latestTag"]).toBeUndefined();
  expect(await getAvailableUpdate({ prefs, request, now: NOW + 23 * HOUR })).toBeNull();
  expect(request.calls).toHaveLength(1);
});

const forced = (prefs, request) => getAvailableUpdate({ force: true, prefs, request, now: NOW });

test("force asks again within 24 hours while checks are enabled", async () => {
  const prefs = fakePrefs({ "sherry.updates.lastCheck": NOW / 1000 });
  const request = release(NEWER);
  expect(await forced(prefs, request)).toEqual({
    status: "available",
    version: "999.0.0",
    url: `https://github.com/kimsherry/sherry-browser/releases/tag/${NEWER}`,
  });
  expect(request.calls[0][1]).toMatchObject({ credentials: "omit", cache: "no-store" });
});

test("force does not override the user turning update checks off", async () => {
  // The force flag comes from page content; honoring it over the off switch
  // would let the page make GitHub requests the user opted out of
  const prefs = fakePrefs({
    "sherry.updates.check.enabled": false,
    "sherry.updates.latestTag": NEWER,
  });
  const before = { ...prefs.values };
  const request = release(NEWER);
  expect(await forced(prefs, request)).toEqual({ status: "disabled" });
  expect(request.calls).toHaveLength(0);
  expect(prefs.values).toEqual(before);
});

test("force is throttled: the last answer replays instead of asking again", async () => {
  const prefs = fakePrefs();
  const request = release(NEWER);
  const first = await forced(prefs, request);
  expect(first.status).toBe("available");
  // A page looping Check Now gets the same answer, not more GitHub requests
  for (const offset of [0, 60 * 1000, 4 * 60 * 1000]) {
    expect(
      await getAvailableUpdate({ force: true, prefs, request, now: NOW + offset }),
    ).toEqual(first);
  }
  expect(request.calls).toHaveLength(1);
  // After the interval a real check happens again
  await getAvailableUpdate({ force: true, prefs, request, now: NOW + 5 * 60 * 1000 });
  expect(request.calls).toHaveLength(2);
  // Turning checks off wins over a replayed answer
  prefs.values["sherry.updates.check.enabled"] = false;
  expect(
    await getAvailableUpdate({ force: true, prefs, request, now: NOW + 5 * 60 * 1000 }),
  ).toEqual({ status: "disabled" });
  expect(request.calls).toHaveLength(2);
});

test("concurrent force checks share one request", async () => {
  const prefs = fakePrefs();
  const request = release(NEWER);
  const [a, b] = await Promise.all([forced(prefs, request), forced(prefs, request)]);
  expect(a).toEqual(b);
  expect(request.calls).toHaveLength(1);
});

test("a failed force check can be retried sooner than a successful one", async () => {
  const prefs = fakePrefs();
  let online = false;
  const request = fakeRequest(() =>
    online ? Response.json({ tag_name: NEWER }) : Promise.reject(new TypeError("NetworkError")),
  );
  expect(await forced(prefs, request)).toEqual({ status: "error" });
  online = true;
  // Still inside the short error window: replayed, no request
  expect(
    await getAvailableUpdate({ force: true, prefs, request, now: NOW + 30 * 1000 }),
  ).toEqual({ status: "error" });
  expect(request.calls).toHaveLength(1);
  expect(
    (await getAvailableUpdate({ force: true, prefs, request, now: NOW + 60 * 1000 })).status,
  ).toBe("available");
  expect(request.calls).toHaveLength(2);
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
  ["rate limit", () => new Response("{}", { status: 403 })],
  ["invalid tag", () => Response.json({ tag_name: "nightly" })],
  ["network error", () => Promise.reject(new TypeError("NetworkError"))],
])("force reports an error after %s, not a cached tag", async (_name, respond) => {
  const prefs = fakePrefs({ "sherry.updates.latestTag": NEWER });
  expect(await forced(prefs, fakeRequest(respond))).toEqual({ status: "error" });
});

test("force reports no release yet on 404, not an error", async () => {
  const prefs = fakePrefs({ "sherry.updates.latestTag": NEWER });
  const request = fakeRequest(() => new Response("{}", { status: 404 }));
  expect(await forced(prefs, request)).toEqual({ status: "none", version: SHERRY_VERSION });
  expect(prefs.values["sherry.updates.latestTag"]).toBeUndefined();
});

test.each([
  ["pre-release tag", { tag_name: "v999.0.0-beta.1" }, "999.0.0-beta.1"],
  ["pre-release flag", { tag_name: NEWER, prerelease: true }, "999.0.0"],
])("force reports a %s as its own status, not an error or an update", async (_n, body, version) => {
  const prefs = fakePrefs({ "sherry.updates.latestTag": NEWER });
  expect(await forced(prefs, fakeRequest(() => Response.json(body)))).toEqual({
    status: "prerelease",
    version,
    url: `https://github.com/kimsherry/sherry-browser/releases/tag/${body.tag_name}`,
  });
  // Never cached as the latest stable release
  expect(prefs.values["sherry.updates.latestTag"]).toBeUndefined();
});

test("force accepts four-part and prefix-less stable tags", async () => {
  expect(await forced(fakePrefs(), release("v999.0.0.1"))).toEqual({
    status: "available",
    version: "999.0.0.1",
    url: "https://github.com/kimsherry/sherry-browser/releases/tag/v999.0.0.1",
  });
  expect(await forced(fakePrefs(), release("999.0.0"))).toEqual({
    status: "available",
    version: "999.0.0",
    url: "https://github.com/kimsherry/sherry-browser/releases/tag/999.0.0",
  });
});

test("a lastCheck in the future does not suppress the check", async () => {
  // Clock set back (or a corrupt pref): the stamp is a year ahead.
  const prefs = fakePrefs({
    "sherry.updates.lastCheck": NOW / 1000 + 365 * 24 * 60 * 60,
  });
  const request = release(NEWER);
  expect(await getAvailableUpdate({ prefs, request, now: NOW })).toEqual({
    version: "999.0.0",
    url: `https://github.com/kimsherry/sherry-browser/releases/tag/${NEWER}`,
  });
  expect(request.calls).toHaveLength(1);
  // The bogus future stamp is overwritten with now, so the normal
  // 24-hour throttle applies from here instead of the future time.
  expect(prefs.values["sherry.updates.lastCheck"]).toBe(NOW / 1000);
  await getAvailableUpdate({ prefs, request, now: NOW + 23 * HOUR });
  expect(request.calls).toHaveLength(1);
  await getAvailableUpdate({ prefs, request, now: NOW + 24 * HOUR });
  expect(request.calls).toHaveLength(2);
});

test("a future lastCheck with a failed check retries on the hourly schedule", async () => {
  const prefs = fakePrefs({
    "sherry.updates.lastCheck": NOW / 1000 + 10 * 365 * 24 * 60 * 60,
  });
  const request = fakeRequest(() => Promise.reject(new TypeError("NetworkError")));
  expect(await getAvailableUpdate({ prefs, request, now: NOW })).toBeNull();
  expect(request.calls).toHaveLength(1);
  // Restamped relative to now: throttled for an hour, not for a decade,
  // and not retried on every new tab either.
  expect(prefs.values["sherry.updates.lastCheck"]).toBeLessThan(NOW / 1000);
  await getAvailableUpdate({ prefs, request, now: NOW + HOUR / 2 });
  expect(request.calls).toHaveLength(1);
  await getAvailableUpdate({ prefs, request, now: NOW + HOUR });
  expect(request.calls).toHaveLength(2);
});

test("force replay does not stick when the clock moves back", async () => {
  const prefs = fakePrefs();
  const request = release(NEWER);
  expect((await forced(prefs, request)).status).toBe("available");
  expect(request.calls).toHaveLength(1);
  // Clock set back an hour: the replayed answer's timestamp is now in
  // the future, so a real check happens instead of replaying until
  // wall-clock time catches up with it.
  const back = await getAvailableUpdate({
    force: true,
    prefs,
    request,
    now: NOW - HOUR,
  });
  expect(back.status).toBe("available");
  expect(request.calls).toHaveLength(2);
});

test("huge prerelease numeric identifiers compare exactly, not as doubles", () => {
  // Past 2^53 these collapse to the same double; Number subtraction
  // called them equal and the newer build was not offered
  expect(isNewerVersion("v1.0.0-99999999999999999999", "v1.0.0-99999999999999999998")).toBe(true);
  expect(isNewerVersion("v1.0.0-99999999999999999998", "v1.0.0-99999999999999999999")).toBe(false);
  expect(isNewerVersion("v1.0.0-100000000000000000000", "v1.0.0-99999999999999999999")).toBe(true);
  expect(isNewerVersion("v1.0.0-007", "v1.0.0-7")).toBe(false);
  expect(isNewerVersion(`v1.0.0-${"9".repeat(200)}`, "v0.1.0")).toBe(false);
});

test("concurrent force and background checks share one GitHub request", async () => {
  const prefs = fakePrefs();
  let releaseResponse;
  const request = fakeRequest(
    () =>
      new Promise((resolve) => {
        releaseResponse = () => resolve(Response.json({ tag_name: NEWER }));
      }),
  );
  const background = getAvailableUpdate({ prefs, request, now: NOW });
  const manual = getAvailableUpdate({ force: true, prefs, request, now: NOW });
  // Let both reach the request before answering
  await Promise.resolve();
  await Promise.resolve();
  expect(request.calls).toHaveLength(1);
  releaseResponse();
  expect((await background)?.version).toBe("999.0.0");
  expect((await manual).status).toBe("available");
  expect(request.calls).toHaveLength(1);
});

test("an oversized chunked body is cut off while reading, not after", async () => {
  const prefs = fakePrefs({ "sherry.updates.latestTag": NEWER });
  let chunksPulled = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      chunksPulled += 1;
      // Endless 16KB chunks, no Content-Length: only a streaming cap
      // stops this; text() would buffer forever
      controller.enqueue(new Uint8Array(16 * 1024).fill(0x61));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = fakeRequest(
    () =>
      new Response(body, {
        headers: { "content-type": "application/json" },
      }),
  );
  expect(await forced(prefs, request)).toEqual({ status: "error" });
  expect(cancelled).toBe(true);
  // 64KB cap / 16KB chunks: a handful pulled, not an unbounded drain
  expect(chunksPulled).toBeLessThanOrEqual(8);
});

test("declared size and media type are judged before the body is read", async () => {
  for (const headers of [
    { "content-type": "application/json", "content-length": "999999999" },
    { "content-type": "application/json", "content-length": "not-a-number" },
    { "content-type": "text/jsonx" },
    { "content-type": "text/html" },
  ]) {
    let bodyRead = false;
    const request = fakeRequest(() => ({
      status: 200,
      ok: true,
      headers: { get: (name) => headers[name] ?? null },
      body: null,
      text: async () => {
        bodyRead = true;
        return JSON.stringify({ tag_name: NEWER });
      },
    }));
    expect(await forced(fakePrefs(), request)).toEqual({ status: "error" });
    expect(bodyRead).toBe(false);
  }
  // GitHub's real media type, parameters and all, still passes
  const ok = fakeRequest(
    () =>
      new Response(JSON.stringify({ tag_name: NEWER }), {
        headers: { "content-type": "application/vnd.github+json; charset=utf-8" },
      }),
  );
  expect((await forced(fakePrefs(), ok)).status).toBe("available");
});
