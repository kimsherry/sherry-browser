import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { stripsResponseCookies } from "../../chrome/scripts/sherry-trackers.mjs";

// sherry-privacy.mjs needs Gecko globals at import time, so its wiring is
// pinned by source assertions here and exercised for real only in a Gecko
// build; the decisions themselves live in sherry-trackers.mjs and are
// unit-tested directly.
const source = readFileSync(
  path.resolve(import.meta.dir, "../../chrome/scripts/sherry-privacy.mjs"),
  "utf8",
);

test("both block and cookieblock strip response Set-Cookie", () => {
  expect(stripsResponseCookies("block")).toBe(true);
  expect(stripsResponseCookies("cookieblock")).toBe(true);
  expect(stripsResponseCookies("allow")).toBe(false);
  expect(stripsResponseCookies(undefined)).toBe(false);
  // The response handler consults the helper, not cookieblock alone: a
  // response that itself crosses the threshold must not set its cookie
  expect(source).toContain("stripsResponseCookies(getAction(");
  expect(source).not.toContain('=== "cookieblock") {\n      try {\n        channel.setResponseHeader');
});

test("a CDN interception exception falls through to the block decision", () => {
  const catchBlock = source.slice(
    source.indexOf("CDN interception failed, falling back"),
    source.indexOf('if (!prefEnabled(PREF_TRACKERS)) return;'),
  );
  expect(catchBlock).toContain("setEmptyRequestHeader");
  // No early return between the interception failure and tracker handling
  expect(catchBlock).not.toContain("return;");
});

test("tracker state file size is checked before it is read", () => {
  expect(source).toContain("IOUtils.stat(path)");
  expect(source.indexOf("IOUtils.stat(path)")).toBeLessThan(
    source.indexOf("IOUtils.readUTF8(path)"),
  );
});
