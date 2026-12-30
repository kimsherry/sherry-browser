/**
 * Pure text helpers for what the Start Page shows: grapheme-safe truncation
 * and human-readable (decoded punycode) hostnames. No DOM, no storage, so
 * pages/test can cover them directly.
 */

// Intl.Segmenter counts user-perceived characters: a family emoji joined
// with ZWJs, a flag, or a letter with combining marks is one grapheme and
// must never be cut in half. Engines without it still get code-point
// slicing, which at least never splits a surrogate pair.
const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

export function graphemes(text) {
  const value = typeof text === "string" ? text : "";
  if (!value) return [];
  if (graphemeSegmenter) {
    return [...graphemeSegmenter.segment(value)].map((part) => part.segment);
  }
  return Array.from(value);
}

/** First grapheme of a string, or "" — for favorite tile initials. */
export function firstGrapheme(text) {
  return graphemes(text)[0] ?? "";
}

/** Caps a string at `max` graphemes, never splitting one in the middle. */
export function truncateGraphemes(text, max) {
  const value = typeof text === "string" ? text : "";
  if (!Number.isFinite(max) || max <= 0) return "";
  const parts = graphemes(value);
  return parts.length <= max ? value : parts.slice(0, max).join("");
}

// --- Punycode (RFC 3492) decoding, for IDN display only -----------------
// Stored URLs keep their xn-- form (that is what navigates); only the label
// a person reads is decoded, the way browser address bars show IDNs.

const PUNY_BASE = 36;
const PUNY_TMIN = 1;
const PUNY_TMAX = 26;
const PUNY_SKEW = 38;
const PUNY_DAMP = 700;
const PUNY_INITIAL_BIAS = 72;
const PUNY_INITIAL_N = 128;

function adaptBias(delta, numPoints, firstTime) {
  let value = firstTime ? Math.floor(delta / PUNY_DAMP) : Math.floor(delta / 2);
  value += Math.floor(value / numPoints);
  let k = 0;
  while (value > ((PUNY_BASE - PUNY_TMIN) * PUNY_TMAX) / 2) {
    value = Math.floor(value / (PUNY_BASE - PUNY_TMIN));
    k += PUNY_BASE;
  }
  return k + Math.floor(((PUNY_BASE - PUNY_TMIN + 1) * value) / (value + PUNY_SKEW));
}

function punyDigit(char) {
  const code = char.charCodeAt(0);
  if (code >= 0x61 && code <= 0x7a) return code - 0x61; // a-z -> 0-25
  if (code >= 0x41 && code <= 0x5a) return code - 0x41; // A-Z -> 0-25
  if (code >= 0x30 && code <= 0x39) return code - 0x30 + 26; // 0-9 -> 26-35
  return PUNY_BASE;
}

/**
 * Decodes one xn-- label to Unicode, or returns null when the label is not
 * valid punycode or decodes to something that must not be shown as a host
 * (controls, separators, bidi overrides). Callers fall back to the raw
 * label, so a bad label displays as stored rather than as a spoof.
 */
export function decodePunycodeLabel(label) {
  if (typeof label !== "string") return null;
  const match = /^xn--(.+)$/i.exec(label);
  if (!match) return null;
  const input = match[1];
  const delimiter = input.lastIndexOf("-");
  const basic = delimiter === -1 ? "" : input.slice(0, delimiter);
  // The part before the last hyphen is copied verbatim and must be ASCII
  if (!/^[\x21-\x7e]*$/.test(basic)) return null;
  const output = Array.from(basic);
  let index = delimiter === -1 ? 0 : delimiter + 1;
  let n = PUNY_INITIAL_N;
  let i = 0;
  let bias = PUNY_INITIAL_BIAS;
  while (index < input.length) {
    const oldI = i;
    let weight = 1;
    for (let k = PUNY_BASE; ; k += PUNY_BASE) {
      if (index >= input.length) return null;
      const digit = punyDigit(input[index++]);
      if (digit >= PUNY_BASE) return null;
      i += digit * weight;
      if (!Number.isSafeInteger(i)) return null;
      const t = k <= bias ? PUNY_TMIN : k >= bias + PUNY_TMAX ? PUNY_TMAX : k - bias;
      if (digit < t) break;
      weight *= PUNY_BASE - t;
      if (!Number.isSafeInteger(weight)) return null;
    }
    const outLength = output.length + 1;
    bias = adaptBias(i - oldI, outLength, oldI === 0);
    n += Math.floor(i / outLength);
    i %= outLength;
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
    output.splice(i, 0, String.fromCodePoint(n));
    i++;
  }
  const decoded = output.join("");
  if (!decoded) return null;
  // A decoded label that looks like URL structure, whitespace, a control, or
  // a bidi/format override is not a name to show a person; keep the xn-- form
  if (/[\s./\\?#@:[\]\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(decoded)) {
    return null;
  }
  return decoded;
}

/**
 * A hostname as a person reads it: each xn-- label decoded, anything else
 * (plain hosts, IPs, [::1]) unchanged. Invalid labels stay as stored.
 */
export function displayHost(hostname) {
  if (typeof hostname !== "string" || !hostname) return "";
  if (hostname.startsWith("[")) return hostname; // IPv6 literal
  return hostname
    .split(".")
    .map((label) => decodePunycodeLabel(label) ?? label)
    .join(".");
}
