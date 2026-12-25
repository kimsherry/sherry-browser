import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CDN_BASE,
  CDN_ENTRIES,
  cdnHosts,
  matchLocalResource,
  urlKey,
} from "../../chrome/scripts/sherry-cdn.mjs";

const root = path.resolve(import.meta.dir, "../..");

test("every manifest URL resolves to its local copy", () => {
  for (const entry of CDN_ENTRIES) {
    for (const url of entry.urls) {
      const match = matchLocalResource(url);
      expect(match).not.toBeNull();
      expect(match.file).toBe(entry.file);
      expect(match.localUrl).toBe(CDN_BASE + entry.file);
    }
  }
});

test("matching ignores scheme, query string and fragment", () => {
  const url = "https://code.jquery.com/jquery-3.7.1.min.js";
  expect(matchLocalResource(url)).not.toBeNull();
  expect(matchLocalResource("http://code.jquery.com/jquery-3.7.1.min.js")).not.toBeNull();
  expect(matchLocalResource(`${url}?ver=1.2.3`)).not.toBeNull();
  expect(matchLocalResource(`${url}#fragment`)).not.toBeNull();
});

test("unknown URLs and invalid input return null", () => {
  expect(matchLocalResource("https://example.com/jquery-3.7.1.min.js")).toBeNull();
  expect(matchLocalResource("https://code.jquery.com/jquery-3.7.0.min.js")).toBeNull();
  expect(matchLocalResource("not a url")).toBeNull();
  expect(matchLocalResource("")).toBeNull();
});

test("urlKey is host plus path", () => {
  expect(urlKey("https://CDN.Example.com/a/b.js?x=1#y")).toBe("cdn.example.com/a/b.js");
});

test("cdnHosts lists every host in the manifest", () => {
  const hosts = cdnHosts();
  expect(hosts.has("code.jquery.com")).toBe(true);
  expect(hosts.has("cdnjs.cloudflare.com")).toBe(true);
  expect(hosts.has("unpkg.com")).toBe(true);
  expect(hosts.has("example.com")).toBe(false);
});

test("bundled files exist and match their SRI hashes", () => {
  for (const entry of CDN_ENTRIES) {
    const file = path.join(root, "chrome/cdn", entry.file);
    const bytes = readFileSync(file);
    const hash = `sha256-${createHash("sha256").update(bytes).digest("base64")}`;
    expect(hash).toBe(entry.integrity);
  }
});
