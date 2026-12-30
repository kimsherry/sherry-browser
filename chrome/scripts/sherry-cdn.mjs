/**
 * Sherry Browser local CDN emulation (Decentraleyes-like).
 *
 * Maps well-known CDN URLs to copies bundled under chrome/cdn/. The parent
 * process intercepts matching GET script requests before they reach the
 * network and delivers the local copy as if it came from the CDN URL
 * (sherry-privacy.mjs), preserving origin, CSP, CORS, and SRI. The CDN never
 * sees the request.
 *
 * Matching ignores the query string and fragment, and treats http and
 * https alike (the local copy is the same bytes either way, and serving
 * it also keeps an http page from fetching it over the network): a CDN
 * URL is identified by its host and path. Any other scheme never
 * matches, and neither does a URL carrying credentials — neither is the
 * plain CDN address the manifest describes, whatever host and path it
 * wears, and the matcher does not rely on its caller to filter them. The host comparison ignores case and
 * trailing dots (code.jquery.com. is the same host), and an explicitly
 * written default port (:80 for http, :443 for https) is the same origin,
 * but a non-default port is a different origin and never matches. The path
 * comparison is exact and case-sensitive, percent-encoding included: URL
 * paths are case-sensitive, and whether a CDN decodes %6a to "j" is the
 * server's business, so an encoded or differently-cased path simply misses
 * and goes to the network like any unknown URL. Add a library by dropping
 * the file into chrome/cdn/ and adding an entry below.
 */

export const CDN_BASE = "chrome://browser/content/sherry/cdn/";

export const CDN_ENTRIES = Object.freeze([
  {
    name: "jQuery",
    version: "3.7.1",
    file: "jquery-3.7.1.min.js",
    integrity: "sha256-/JqT3SQfawRcv/BIHPThkBvs0OEvtFFmqPF/lYI/Cxo=",
    urls: [
      "https://code.jquery.com/jquery-3.7.1.min.js",
      "https://ajax.googleapis.com/ajax/libs/jquery/3.7.1/jquery.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js",
      "https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js",
      "https://unpkg.com/jquery@3.7.1/dist/jquery.min.js",
    ],
  },
  {
    name: "Lodash",
    version: "4.17.21",
    file: "lodash-4.17.21.min.js",
    integrity: "sha256-qXBd/EfAdjOA2FGrGAG+b3YBn2tn5A6bhz+LSgYD96k=",
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/lodash.js/4.17.21/lodash.min.js",
      "https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js",
      "https://unpkg.com/lodash@4.17.21/lodash.min.js",
    ],
  },
  {
    name: "Moment.js",
    version: "2.30.1",
    file: "moment-2.30.1.min.js",
    integrity: "sha256-Wz7vWK+PBRpzNQ+1MMzRgm5qIeqECmDVqbgay204I6A=",
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/moment.js/2.30.1/moment.min.js",
      "https://cdn.jsdelivr.net/npm/moment@2.30.1/moment.min.js",
      "https://unpkg.com/moment@2.30.1/moment.min.js",
    ],
  },
  {
    name: "React",
    version: "18.3.1",
    file: "react-18.3.1.production.min.js",
    integrity: "sha256-2Unxw2h67a3O2shSYYZfKbF80nOZfn9rK/xTsvnUxN0=",
    urls: [
      "https://unpkg.com/react@18.3.1/umd/react.production.min.js",
      "https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js",
    ],
  },
  {
    name: "React DOM",
    version: "18.3.1",
    file: "react-dom-18.3.1.production.min.js",
    integrity: "sha256-NfT5dPSyvNRNpzljNH+JUuNB+DkJ5EmCJ9Tia5j2bw0=",
    urls: [
      "https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js",
      "https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js",
    ],
  },
]);

/**
 * Host + path, the part of a CDN URL that identifies the library. Trailing
 * dots are dropped from the host; a non-default port stays in the key, so
 * it can never equal a manifest key (the URL parser already erases an
 * explicit default port). Throws for non-string or unparseable input.
 */
export function urlKey(url) {
  if (typeof url !== "string") throw new TypeError("url must be a string");
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TypeError(`not a web URL: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new TypeError("CDN URL must not carry credentials");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  const port = parsed.port ? `:${parsed.port}` : "";
  return `${host}${port}${parsed.pathname}`;
}

const byKey = new Map();
for (const entry of CDN_ENTRIES) {
  for (const url of entry.urls) byKey.set(urlKey(url), entry);
}

/**
 * Returns the local copy for a CDN URL, or null when there is none.
 * The result includes `localUrl` for the parent process to read in-place.
 */
export function matchLocalResource(url) {
  let key;
  try {
    key = urlKey(url);
  } catch {
    return null;
  }
  const entry = byKey.get(key);
  if (!entry) return null;
  return {
    name: entry.name,
    version: entry.version,
    file: entry.file,
    integrity: entry.integrity,
    localUrl: CDN_BASE + entry.file,
  };
}

/** Every host that has at least one local copy. */
export function cdnHosts() {
  return new Set(CDN_ENTRIES.flatMap((entry) => entry.urls.map((url) => new URL(url).hostname)));
}

/**
 * Whether a base64 SHA-256 of the bundled file matches the manifest SRI hash.
 * The parent process checks this at runtime before serving a local copy, so a
 * corrupted or swapped bundle file is never delivered as the CDN's script.
 */
export function integrityMatches(match, sha256Base64) {
  return Boolean(match?.integrity) && `sha256-${sha256Base64}` === match.integrity;
}
