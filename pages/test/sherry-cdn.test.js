import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CDN_BASE,
  CDN_ENTRIES,
  cdnHosts,
  integrityMatches,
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

test("trailing-dot hosts and explicit default ports still match", () => {
  // code.jquery.com. is the same host; :443/:80 are the default ports.
  expect(matchLocalResource("https://code.jquery.com./jquery-3.7.1.min.js")).not.toBeNull();
  expect(matchLocalResource("https://code.jquery.com.../jquery-3.7.1.min.js")).not.toBeNull();
  expect(matchLocalResource("https://code.jquery.com:443/jquery-3.7.1.min.js")).not.toBeNull();
  expect(matchLocalResource("http://code.jquery.com:80/jquery-3.7.1.min.js")).not.toBeNull();
  expect(urlKey("https://Code.JQuery.com./a.js")).toBe("code.jquery.com/a.js");
});

test("non-default ports never match", () => {
  // A different port is a different origin, even on a CDN host.
  expect(matchLocalResource("https://code.jquery.com:8443/jquery-3.7.1.min.js")).toBeNull();
  expect(matchLocalResource("https://code.jquery.com:80/jquery-3.7.1.min.js")).toBeNull();
  expect(matchLocalResource("http://code.jquery.com:443/jquery-3.7.1.min.js")).toBeNull();
});

test("path matching is case-sensitive and does not decode percent-encoding", () => {
  // URL paths are case-sensitive, so a differently-cased path is a
  // different resource on the server and must not be served the local copy.
  expect(matchLocalResource("https://code.jquery.com/JQUERY-3.7.1.MIN.JS")).toBeNull();
  expect(matchLocalResource("https://code.jquery.com/Jquery-3.7.1.min.js")).toBeNull();
  // %6a is "j" only if the server decodes it; guessing would risk serving
  // the local copy for a path the CDN treats as something else.
  expect(matchLocalResource("https://code.jquery.com/%6aquery-3.7.1.min.js")).toBeNull();
  expect(matchLocalResource("https://code.jquery.com/jquery%2D3.7.1.min.js")).toBeNull();
});

test("non-string input returns null instead of being coerced", () => {
  for (const input of [null, undefined, 42, true, {}, [], Symbol("url")]) {
    expect(matchLocalResource(input)).toBeNull();
  }
  // An object whose toString yields a CDN URL is still not a URL string.
  expect(
    matchLocalResource({ toString: () => "https://code.jquery.com/jquery-3.7.1.min.js" }),
  ).toBeNull();
  expect(() => urlKey(null)).toThrow();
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

test("integrityMatches gates serving the local copy on the SRI hash", () => {
  const match = matchLocalResource("https://code.jquery.com/jquery-3.7.1.min.js");
  const bytes = readFileSync(path.join(root, "chrome/cdn", match.file));
  const good = createHash("sha256").update(bytes).digest("base64");
  expect(integrityMatches(match, good)).toBe(true);
  const bad = createHash("sha256").update("tampered").digest("base64");
  expect(integrityMatches(match, bad)).toBe(false);
  expect(integrityMatches(null, good)).toBe(false);
  expect(integrityMatches(match, "")).toBe(false);
});

test("only http(s) URLs without credentials can match", () => {
  const path = "/jquery-3.7.1.min.js";
  // Same host and path, but not the plain CDN address: other schemes
  // and credentialed URLs never match, whoever the caller is
  for (const url of [
    `ftp://code.jquery.com${path}`,
    `file://code.jquery.com${path}`,
    `chrome://code.jquery.com${path}`,
    `ws://code.jquery.com${path}`,
    `https://user:pass@code.jquery.com${path}`,
    `https://user@code.jquery.com${path}`,
    `http://:pass@code.jquery.com${path}`,
  ]) {
    expect(matchLocalResource(url)).toBeNull();
    expect(() => urlKey(url)).toThrow();
  }
  expect(matchLocalResource(`http://code.jquery.com${path}`)).not.toBeNull();
  expect(matchLocalResource(`https://code.jquery.com${path}`)).not.toBeNull();
});
