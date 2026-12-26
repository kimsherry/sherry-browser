/**
 * Sherry Browser privacy service (parent process).
 *
 * Wires the heuristic tracker engine (sherry-trackers.mjs) and the local CDN
 * matcher (sherry-cdn.mjs) into Gecko's network notifications:
 *
 *   - http-on-modify-request: learn third-party domains, block or cookie-block
 *     trackers, and strip cookies for matched CDN script requests.
 *   - http-on-examine-response (and the cached/merged variants): replace
 *     matched CDN GET script payloads in-place via nsITraceableChannel, learn
 *     from Set-Cookie headers, and strip them for cookie-blocked domains.
 *
 * Loaded once per process by sherry-bootstrap.mjs as a module-scoped singleton
 * so every window and AboutNewTabParent share the same instance.
 */

import {
  createTrackerState,
  getAction,
  getStats as getTrackerStats,
  normalizeHost,
  parseTrackerState,
  pruneState,
  recordBlocked,
  recordRequest,
} from "./sherry-trackers.mjs";
import { matchLocalResource } from "./sherry-cdn.mjs";

const PREF_TRACKERS = "sherry.trackers.heuristic.enabled";
const PREF_CDN = "sherry.cdn.local.enabled";
const PREF_TOR = "sherry.tor.enabled";
const STATE_FILENAME = "sherry-trackers.json";
const SAVE_DELAY_MS = 5000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

const OBSERVER_TOPICS = [
  "http-on-modify-request",
  "http-on-examine-response",
  "http-on-examine-cached-response",
  "http-on-examine-merged-response",
  "profile-before-change",
];

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const EMPTY_STATS = Object.freeze({
  domains: 0,
  trackers: 0,
  blockedDomains: 0,
  cookieBlockedDomains: 0,
  blockedRequests: 0,
  cookieBlockedRequests: 0,
  cdnServed: 0,
});

const localResourceCache = new Map();

function prefEnabled(name) {
  try {
    return Services.prefs.getBoolPref(name, true);
  } catch {
    return true;
  }
}

function isEphemeralMode(loadInfo) {
  if (loadInfo?.originAttributes?.privateBrowsingId > 0) return true;
  try {
    return Services.prefs.getBoolPref(PREF_TOR, false);
  } catch {
    return false;
  }
}

function isEligibleCdnChannel(channel) {
  return (
    channel.requestMethod === "GET" &&
    channel.loadInfo?.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_SCRIPT
  );
}

function readLocalResource(localUrl) {
  if (localResourceCache.has(localUrl)) {
    return localResourceCache.get(localUrl);
  }
  const channel = Services.io.newChannelFromURI(
    Services.io.newURI(localUrl),
    null,
    Services.scriptSecurityManager.getSystemPrincipal(),
    null,
    Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,
    Ci.nsIContentPolicy.TYPE_OTHER,
  );
  const input = channel.open();
  const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(
    Ci.nsIBinaryInputStream,
  );
  try {
    binary.setInputStream(input);
    const bytes = Uint8Array.from(binary.readByteArray(input.available()));
    localResourceCache.set(localUrl, bytes);
    return bytes;
  } finally {
    binary.close();
    input.close();
  }
}

class LocalCdnStreamListener {
  constructor(bytes) {
    this.originalListener = null;
    this.bytes = bytes;
    this.delivered = false;
    this.QueryInterface = ChromeUtils.generateQI([
      "nsIStreamListener",
      "nsIRequestObserver",
    ]);
  }

  onStartRequest(request) {
    this.originalListener.onStartRequest(request);
  }

  onDataAvailable(_request, inputStream, _offset, count) {
    const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(
      Ci.nsIBinaryInputStream,
    );
    binary.setInputStream(inputStream);
    binary.readByteArray(count);
  }

  onStopRequest(request, _statusCode) {
    try {
      if (!this.delivered && this.bytes) {
        this.delivered = true;
        const stream = Cc[
          "@mozilla.org/io/arraybuffer-input-stream;1"
        ].createInstance(Ci.nsIArrayBufferInputStream);
        stream.setData(
          this.bytes.buffer,
          this.bytes.byteOffset,
          this.bytes.byteLength,
        );
        this.originalListener.onDataAvailable(
          request,
          stream,
          0,
          this.bytes.byteLength,
        );
      }
    } catch (error) {
      console.error("Sherry: failed to deliver local CDN script", error);
      this.originalListener.onStopRequest(request, Cr.NS_ERROR_FAILURE);
      return;
    }
    this.originalListener.onStopRequest(request, Cr.NS_OK);
  }
}

/** Replaces a GET script response body in-place without redirecting to chrome://. */
function replaceResponseWithLocalCdn(channel, match) {
  const bytes = readLocalResource(match.localUrl);
  const traceable = channel.QueryInterface(Ci.nsITraceableChannel);
  // Gecko forbids mutating Content-Type via setResponseHeader (NS_ERROR_ILLEGAL_VALUE).
  channel.contentType = "application/javascript";
  channel.contentCharset = "utf-8";
  // Disable gzip/br decoding so our uncompressed local bytes reach the parser and SRI intact.
  try {
    channel.QueryInterface(Ci.nsIEncodedChannel).applyConversion = false;
  } catch {
    // Channel may not implement nsIEncodedChannel.
  }
  try {
    channel.setResponseHeader("Content-Encoding", "", false);
  } catch {
    // Header may not be present.
  }
  try {
    channel.setResponseHeader("Content-Length", String(bytes.byteLength), false);
  } catch {
    // Header may not be mutable.
  }
  const listener = new LocalCdnStreamListener(bytes);
  listener.originalListener = traceable.setNewListener(listener);
}

/** First-party site: eTLD+1, so blog.example.com and example.com are one site. */
function firstPartySite(host) {
  if (!host) return "";
  try {
    return normalizeHost(Services.eTLD.getBaseDomainFromHost(host));
  } catch {
    return normalizeHost(host);
  }
}

class PrivacyService {
  constructor() {
    this.state = createTrackerState();
    this.cdnServed = 0;
    this.saveTimer = 0;
    this.saving = null;
    this.saveDirty = false;
    this.lastPrune = 0;
    this.observing = false;
    this.QueryInterface = ChromeUtils.generateQI(["nsIObserver"]);
  }

  async init() {
    if (this.observing) return;
    this.observing = true;
    await this.load();
    for (const topic of OBSERVER_TOPICS) {
      Services.obs.addObserver(this, topic);
    }
  }

  shutdown() {
    if (this.saveTimer) {
      lazy.clearTimeout(this.saveTimer);
      this.saveTimer = 0;
    }
    if (this.observing) {
      this.observing = false;
      for (const topic of OBSERVER_TOPICS) {
        try {
          Services.obs.removeObserver(this, topic);
        } catch {
          // Already removed.
        }
      }
    }
    this.save().catch(console.error);
  }

  async load() {
    try {
      const path = PathUtils.join(PathUtils.localProfileDir, STATE_FILENAME);
      const raw = await IOUtils.readUTF8(path);
      this.state = parseTrackerState(raw);
      pruneState(this.state);
      try {
        const parsed = JSON.parse(raw);
        if (Number.isFinite(parsed?.cdnServed)) {
          this.cdnServed = Math.max(0, Math.floor(parsed.cdnServed));
        }
      } catch {
        // Already handled by parseTrackerState.
      }
    } catch {
      // First run, or the file is unreadable: start fresh.
    }
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = lazy.setTimeout(() => {
      this.saveTimer = 0;
      this.save().catch(console.error);
    }, SAVE_DELAY_MS);
  }

  async save() {
    if (this.saving) {
      this.saveDirty = true;
      return this.saving;
    }
    this.saving = (async () => {
      try {
        do {
          this.saveDirty = false;
          pruneState(this.state);
          const path = PathUtils.join(PathUtils.localProfileDir, STATE_FILENAME);
          await IOUtils.writeUTF8(
            path,
            JSON.stringify({ ...this.state, cdnServed: this.cdnServed }),
            { tmpPath: `${path}.tmp` },
          );
        } while (this.saveDirty);
      } catch (error) {
        console.error("Sherry: failed to save tracker state", error);
      } finally {
        this.saving = null;
      }
    })();
    return this.saving;
  }

  observe(subject, topic) {
    if (topic === "profile-before-change") {
      this.shutdown();
      return;
    }
    let channel;
    try {
      channel = subject.QueryInterface(Ci.nsIHttpChannel);
    } catch {
      return;
    }
    if (topic === "http-on-modify-request") this.onRequest(channel);
    else this.onResponse(channel);
  }

  /** { firstParty, thirdParty, ephemeral } for a third-party http(s) subresource, else null. */
  requestInfo(channel) {
    const loadInfo = channel.loadInfo;
    if (!loadInfo) return null;
    if (loadInfo.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_DOCUMENT) {
      return null;
    }

    const uri = channel.URI;
    if (!uri || (uri.scheme !== "http" && uri.scheme !== "https")) return null;
    const thirdParty = normalizeHost(uri.host);
    if (!thirdParty) return null;

    const principal = loadInfo.topLevelPrincipal || loadInfo.loadingPrincipal;
    if (!principal || principal.isSystemPrincipal) return null;
    let host;
    try {
      host = principal.host;
    } catch {
      return null;
    }
    const firstParty = firstPartySite(host);
    if (!firstParty || firstParty === firstPartySite(thirdParty)) return null;
    return { firstParty, thirdParty, ephemeral: isEphemeralMode(loadInfo) };
  }

  onRequest(channel) {
    const info = this.requestInfo(channel);
    if (!info) return;

    if (prefEnabled(PREF_CDN) && isEligibleCdnChannel(channel)) {
      const match = matchLocalResource(channel.URI.spec);
      if (match) {
        try {
          channel.setEmptyRequestHeader("Cookie");
        } catch {
          // Header already gone.
        }
        return;
      }
    }

    if (!prefEnabled(PREF_TRACKERS)) return;

    let cookies = false;
    try {
      cookies = channel.getRequestHeader("Cookie") !== "";
    } catch {
      // No Cookie header.
    }

    let mutated = false;
    if (!info.ephemeral) {
      const prev = this.state.domains[info.thirdParty];
      const isNewSite = !prev || !prev.sites.includes(info.firstParty);
      const isNewCookie = cookies && (!prev || !prev.cookies);
      recordRequest(this.state, {
        firstParty: info.firstParty,
        thirdParty: info.thirdParty,
        cookies,
      });
      mutated = isNewSite || isNewCookie;
    }

    const action = getAction(this.state, info.thirdParty);
    if (action === "block") {
      channel.cancel(Cr.NS_BINDING_ABORTED);
      if (!info.ephemeral) {
        recordBlocked(this.state, info.thirdParty);
        mutated = true;
      }
    } else if (action === "cookieblock") {
      try {
        channel.setEmptyRequestHeader("Cookie");
      } catch {
        // Header already gone.
      }
      if (!info.ephemeral) {
        recordBlocked(this.state, info.thirdParty, { cookieBlocked: true });
        mutated = true;
      }
    }
    if (!info.ephemeral && mutated) this.scheduleSave();
  }

  onResponse(channel) {
    const info = this.requestInfo(channel);
    if (!info) return;

    if (prefEnabled(PREF_CDN) && isEligibleCdnChannel(channel)) {
      const match = matchLocalResource(channel.URI.spec);
      if (match) {
        try {
          replaceResponseWithLocalCdn(channel, match);
          try {
            channel.setResponseHeader("Set-Cookie", "", false);
          } catch {
            // Header already gone.
          }
          if (!info.ephemeral) {
            this.cdnServed += 1;
            this.scheduleSave();
          }
          return;
        } catch {
          // Fall through gracefully without breaking the page if tracing fails.
        }
      }
    }

    if (!prefEnabled(PREF_TRACKERS)) return;

    let setsCookie = false;
    try {
      setsCookie = channel.getResponseHeader("Set-Cookie") !== "";
    } catch {
      // No Set-Cookie header.
    }
    if (!setsCookie) return;

    let mutated = false;
    if (!info.ephemeral) {
      const prev = this.state.domains[info.thirdParty];
      const isNewSite = !prev || !prev.sites.includes(info.firstParty);
      const isNewCookie = !prev || !prev.cookies;
      recordRequest(this.state, {
        firstParty: info.firstParty,
        thirdParty: info.thirdParty,
        cookies: true,
      });
      mutated = isNewSite || isNewCookie;
    }

    if (getAction(this.state, info.thirdParty) === "cookieblock") {
      try {
        channel.setResponseHeader("Set-Cookie", "", false);
      } catch {
        // Header already gone.
      }
    }
    if (!info.ephemeral && mutated) this.scheduleSave();
  }

  maybePrune() {
    const now = Date.now();
    if (now - this.lastPrune < PRUNE_INTERVAL_MS) return;
    this.lastPrune = now;
    pruneState(this.state, { now });
  }

  getStats() {
    this.maybePrune();
    return { ...getTrackerStats(this.state), cdnServed: this.cdnServed };
  }
}

let service = null;

/** Registers the service once per process. Safe to call from every window. */
export function ensurePrivacyService() {
  if (service) return service;
  service = new PrivacyService();
  service.init().catch(console.error);
  return service;
}

/** Stats for the Start Page. Returns zeros before the service has started. */
export function getPrivacyStats() {
  return service ? service.getStats() : { ...EMPTY_STATS };
}
