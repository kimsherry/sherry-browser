import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../..");

function sherryPrefs(file) {
  const text = readFileSync(path.join(root, file), "utf8");
  const start = text.indexOf("/* Sherry chrome");
  return text
    .slice(start)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("pref(") || line.startsWith("sticky_pref("));
}

test("prefs.js and firefox-branding.js carry the same Sherry prefs", () => {
  expect(sherryPrefs("branding/sherry/prefs.js")).toEqual(
    sherryPrefs("branding/sherry/pref/firefox-branding.js"),
  );
});
