/**
 * Sherry Browser privacy service (parent process).
 *
 * Wires the heuristic tracker engine (sherry-trackers.mjs) and the local CDN
 * matcher (sherry-cdn.mjs) into Gecko's network notifications:
 *
 *   - http-on-modify-request: learn third-party domains, block or cookie-block
 *     trackers, and intercept matched CDN script requests before they reach
 *     the network, delivering the bundled copy instead.
 *   - http-on-examine-response (and the cached/merged variants): fallback
 *     in-place replacement for matched CDN GET scripts that were not
 *     intercepted, learn from Set-Cookie headers, and strip them for
 *     blocked and cookie-blocked domains alike.
 *
 * Loaded once per process by sherry-bootstrap.mjs as a module-scoped singleton
 * so every window and AboutNewTabParent share the same instance.
 *
 * Private-browsing and Tor requests never read or write the persisted
 * profile state: each gets its own in-memory tracker state, learned and
 * enforced only within that mode. The private state is discarded when
 * the last private-browsing context exits, the Tor state whenever Tor
 * mode is toggled, and both at shutdown. Blocking in a
 * private window therefore cannot be probed to learn what the normal
 * profile has seen (and vice versa), at the cost of re-learning trackers
 * there. Local CDN serving still applies in both modes; it uses no
 * browsing data. User allowances and the stats/list APIs apply to the
 * normal profile only.
 */

import {
  createTrackerState,
  DEFAULT_BLOCK_THRESHOLD,
  domainKey,
  getAction,
  getStats as getTrackerStats,
  listTrackerDomains,
  MAX_TRACKER_STATE_CHARS,
  normalizeHost,
  parseTrackerState,
  pruneState,
  recordBlocked,
  recordRequest,
  scoreDomain,
  setAllowed as setDomainAllowed,
  stripsResponseCookies,
} from "./sherry-trackers.mjs";
import {
  CDN_BASE,
  CDN_ENTRIES,
  integrityMatches,
  matchLocalResource,
} from "./sherry-cdn.mjs";

const PREF_TRACKERS = "sherry.trackers.heuristic.enabled";
const PREF_CDN = "sherry.cdn.local.enabled";
const PREF_TOR = "sherry.tor.enabled";
const STATE_FILENAME = "sherry-trackers.json";
const SAVE_DELAY_MS = 5000;
// A request that teaches nothing new still refreshes lastSeen in memory.
// Persisting that at most this often bounds how stale the on-disk
// lastSeen can be, so a crash or kill cannot make a domain seen minutes
// ago look untouched for 30 days and get pruned on the next start.
const LAST_SEEN_SAVE_INTERVAL_MS = 5 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

const OBSERVER_TOPICS = [
  "http-on-modify-request",
  "http-on-examine-response",
  "http-on-examine-cached-response",
  "http-on-examine-merged-response",
  "profile-before-change",
  "last-pb-context-exited",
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

/**
 * localUrl -> { bytes, retryAfter }. Verified bytes are cached for the
 * process lifetime. A failed read/verification (including a truncated
 * read, which cannot pass the SRI check) is cached only until retryAfter,
 * so a transient short read never poisons the cache and a corrupt bundle
 * is not re-read on every request either.
 */
const localResourceCache = new Map();
const LOCAL_RESOURCE_RETRY_MS = 60 * 1000;

function prefEnabled(name) {
  try {
    return Services.prefs.getBoolPref(name, true);
  } catch {
    return true;
  }
}

/**
 * "tor", "private" or null for a request. Tor wins when both apply: it is
 * the stronger isolation boundary, and its state must not be mixed with
 * ordinary private-browsing state either.
 */
function ephemeralKind(loadInfo) {
  try {
    if (Services.prefs.getBoolPref(PREF_TOR, false)) return "tor";
  } catch {
    // Fall through to the private-browsing check.
  }
  if (loadInfo?.originAttributes?.privateBrowsingId > 0) return "private";
  return null;
}

function isEligibleCdnChannel(channel) {
  return (
    channel.requestMethod === "GET" &&
    channel.loadInfo?.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_SCRIPT
  );
}

function localResourceChannel(localUrl) {
  return Services.io.newChannelFromURI(
    Services.io.newURI(localUrl),
    null,
    Services.scriptSecurityManager.getSystemPrincipal(),
    null,
    Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,
    Ci.nsIContentPolicy.TYPE_OTHER,
  );
}

function concatChunks(chunks, total) {
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/**
 * Synchronous read, used only when a matched request arrives before the
 * asynchronous prewarm below has populated the cache (or after the CDN
 * pref was toggled on mid-session): interception must decide before the
 * request reaches the network, so it cannot await. The loop reads until
 * the stream reports nothing available; a short read is still possible
 * in principle, but the SRI check in verifiedLocalBytes rejects truncated
 * bytes and the failure is not cached permanently.
 */
function readLocalResource(localUrl) {
  const input = localResourceChannel(localUrl).open();
  const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(
    Ci.nsIBinaryInputStream,
  );
  try {
    binary.setInputStream(input);
    const chunks = [];
    let total = 0;
    let available;
    while ((available = input.available()) > 0) {
      const chunk = binary.readByteArray(available);
      if (!chunk.length) break;
      chunks.push(chunk);
      total += chunk.length;
    }
    if (!total) throw new Error(`empty bundled resource: ${localUrl}`);
    return concatChunks(chunks, total);
  } finally {
    binary.close();
    input.close();
  }
}

/** Asynchronous read of one bundled file via nsIStreamListener. */
function readLocalResourceAsync(localUrl) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const listener = {
      QueryInterface: ChromeUtils.generateQI([
        "nsIStreamListener",
        "nsIRequestObserver",
      ]),
      onStartRequest() {},
      onDataAvailable(_request, inputStream, _offset, count) {
        const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(
          Ci.nsIBinaryInputStream,
        );
        binary.setInputStream(inputStream);
        let remaining = count;
        while (remaining > 0) {
          const chunk = binary.readByteArray(remaining);
          if (!chunk.length) break;
          chunks.push(chunk);
          total += chunk.length;
          remaining -= chunk.length;
        }
      },
      onStopRequest(_request, statusCode) {
        if (statusCode === Cr.NS_OK && total > 0) {
          resolve(concatChunks(chunks, total));
        } else {
          reject(new Error(`failed to read ${localUrl}: ${statusCode}`));
        }
      },
    };
    try {
      localResourceChannel(localUrl).asyncOpen(listener);
    } catch (error) {
      reject(error);
    }
  });
}

function cacheVerifiedBytes(match, read) {
  if (integrityMatches(match, sha256Base64(read))) {
    localResourceCache.set(match.localUrl, { bytes: read, retryAfter: 0 });
    return read;
  }
  const existing = localResourceCache.get(match.localUrl)?.bytes;
  if (existing) return existing; // a concurrent read already verified it
  console.error(
    `Sherry: bundled ${match.file} does not match its SRI hash, not serving it locally`,
  );
  localResourceCache.set(match.localUrl, {
    bytes: null,
    retryAfter: Date.now() + LOCAL_RESOURCE_RETRY_MS,
  });
  return null;
}

function cacheReadFailure(match, error) {
  // Never overwrite verified bytes a concurrent sync read already cached.
  if (localResourceCache.get(match.localUrl)?.bytes) return;
  console.error(`Sherry: failed to read bundled ${match.file}`, error);
  localResourceCache.set(match.localUrl, {
    bytes: null,
    retryAfter: Date.now() + LOCAL_RESOURCE_RETRY_MS,
  });
}

/**
 * Reads and verifies every bundled library asynchronously at startup so
 * the request path normally never does synchronous IO. Sequential on
 * purpose: five small files, no burst. Failures only set the retry
 * window; verifiedLocalBytes falls back to a sync read after it.
 */
async function prewarmLocalResources() {
  for (const entry of CDN_ENTRIES) {
    const match = {
      file: entry.file,
      integrity: entry.integrity,
      localUrl: CDN_BASE + entry.file,
    };
    if (localResourceCache.get(match.localUrl)?.bytes) continue;
    try {
      cacheVerifiedBytes(match, await readLocalResourceAsync(match.localUrl));
    } catch (error) {
      cacheReadFailure(match, error);
    }
  }
}

function sha256Base64(bytes) {
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  hash.init(Ci.nsICryptoHash.SHA256);
  hash.update(Array.from(bytes), bytes.length);
  return hash.finish(true); // base64
}

/**
 * Bundled bytes for a CDN match, verified against the manifest SRI hash, or
 * null when the bundle is missing/corrupt. Null means the request must go
 * to the network as a normal third-party request. Normally served from the
 * prewarmed cache; the synchronous read here is the early-request fallback
 * described at readLocalResource.
 */
function verifiedLocalBytes(match) {
  const cached = localResourceCache.get(match.localUrl);
  if (cached?.bytes) return cached.bytes;
  if (cached && Date.now() < cached.retryAfter) return null;
  try {
    return cacheVerifiedBytes(match, readLocalResource(match.localUrl));
  } catch (error) {
    cacheReadFailure(match, error);
    return null;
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
    // Drain and discard whatever the network sent (fallback path only; an
    // intercepted request never gets here).
    try {
      const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(
        Ci.nsIBinaryInputStream,
      );
      binary.setInputStream(inputStream);
      binary.readByteArray(count);
    } catch {
      // Nothing to drain.
    }
  }

  // Delivers the local bytes and reports NS_OK whatever the channel status
  // was. That is what makes interception work: the request is cancelled in
  // http-on-modify-request, before any connection, and the script loader
  // still receives a successful load of the bundled copy under the CDN URL,
  // so origin, CSP and SRI checks see exactly the expected script.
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

/**
 * Serves a matched CDN script from the bundle without any network request:
 * wrap the listener, then cancel the channel in http-on-modify-request,
 * before DNS or a connection. The wrapper delivers the local bytes on stop
 * and reports success (see LocalCdnStreamListener.onStopRequest).
 *
 * Redirecting to the chrome:// copy instead is not an option: web content
 * may not load chrome:// subresources. Returns true when the request was
 * taken over, false when no verified local copy exists. Throws only before
 * the listener is installed, so the caller can fall back safely.
 */
function interceptCdnRequest(channel, match) {
  const bytes = verifiedLocalBytes(match);
  if (!bytes) return false;
  const traceable = channel.QueryInterface(Ci.nsITraceableChannel);
  const listener = new LocalCdnStreamListener(bytes);
  listener.originalListener = traceable.setNewListener(listener);
  // Past this point the wrapper owns delivery; never throw into the caller.
  try {
    channel.contentType = "application/javascript";
    channel.contentCharset = "utf-8";
  } catch {
    // The script loader sniffs or rejects on its own; delivery still happens.
  }
  try {
    channel.cancel(Cr.NS_BINDING_ABORTED);
  } catch (error) {
    // The request may reach the network after all, but the wrapper still
    // replaces the body, so the page gets the local copy either way.
    console.error("Sherry: failed to cancel intercepted CDN request", error);
  }
  return true;
}

/**
 * Fallback for a matched GET script that reached the network anyway (e.g.
 * interception threw, or a cached response): replace the body in-place
 * without redirecting to chrome://. Only 2xx responses are replaced:
 * redirects are left alone so the target channel gets its own chance to
 * be intercepted, and a 4xx/5xx error must reach the page as an error
 * instead of being masked by a successful local script.
 */
function replaceResponseWithLocalCdn(channel, match) {
  if (!(channel.responseStatus >= 200 && channel.responseStatus < 300)) return false;
  const bytes = verifiedLocalBytes(match);
  if (!bytes) return false;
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
  return true;
}

/**
 * Registrable domain (eTLD+1) for a host, via nsIEffectiveTLDService.
 * Throws for IP literals and unknown TLDs; domainKey() in
 * sherry-trackers.mjs catches that and falls back to the host itself.
 * Both first-party sites and third-party tracker keys use this, so
 * blog.example.com and example.com are one site and a tracker rotating
 * subdomains keeps one score.
 */
function baseDomain(host) {
  return Services.eTLD.getBaseDomainFromHost(host);
}

class PrivacyService {
  constructor() {
    this.state = createTrackerState();
    // In-memory only, never persisted (see the header comment).
    this.privateState = createTrackerState();
    this.torState = createTrackerState();
    this.cdnServed = 0;
    this.saveTimer = 0;
    this.saving = null;
    this.saveDirty = false;
    this.lastSeenSaveAt = 0;
    this.finalSaveDone = false;
    this.loaded = false;
    this.lastPrune = 0;
    this.observing = false;
    this.ready = null; // init() promise, set by ensurePrivacyService
    this.QueryInterface = ChromeUtils.generateQI(["nsIObserver"]);
  }

  async init() {
    if (this.observing) return;
    this.observing = true;
    this.finalSaveDone = false;
    if (prefEnabled(PREF_CDN)) {
      // Not awaited: stats/allowance callers must not wait on bundle IO,
      // and early requests fall back to the synchronous read.
      prewarmLocalResources().catch(console.error);
    }
    await this.load();
    for (const topic of OBSERVER_TOPICS) {
      Services.obs.addObserver(this, topic);
    }
    // Toggling Tor mode starts its ephemeral state over (observe()).
    Services.prefs.addObserver(PREF_TOR, this);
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
      try {
        Services.prefs.removeObserver(PREF_TOR, this);
      } catch {
        // Already removed.
      }
    }
    // Ephemeral learning dies with the process, by design.
    this.privateState = createTrackerState();
    this.torState = createTrackerState();
    // Nothing was ever loaded (shutdown raced init): the in-memory state
    // is empty and must not overwrite the persisted one.
    if (!this.loaded) return;
    // profile-before-change does not wait for promises: an async
    // IOUtils.writeUTF8 started here may never land before exit. Write
    // synchronously instead, falling back to the async save if the sync
    // path is unavailable for any reason.
    if (!this.saveSync()) this.save().catch(console.error);
  }

  /**
   * Synchronous final save via nsIFileOutputStream (IOUtils has no sync
   * write). Writes a temp file and moves it over the state file, like
   * the async path, so a crash mid-write cannot truncate the last good
   * state. Returns false when anything failed, leaving the caller to
   * try the async save. One race remains: an async save already in
   * flight when shutdown begins may still rename its (slightly older)
   * snapshot over this one; finalSaveDone stops it from writing again,
   * and the snapshot it holds is at most one save delay behind.
   */
  saveSync() {
    try {
      pruneState(this.state);
      const text = JSON.stringify({ ...this.state, cdnServed: this.cdnServed });
      // ProfLD is the local profile directory, PathUtils.localProfileDir.
      const file = Services.dirsvc.get("ProfLD", Ci.nsIFile);
      file.append(STATE_FILENAME);
      const tmpFile = file.clone();
      tmpFile.leafName = `${STATE_FILENAME}.tmp`;
      const stream = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(
        Ci.nsIFileOutputStream,
      );
      // PR_WRONLY | PR_CREATE_FILE | PR_TRUNCATE
      stream.init(tmpFile, 0x02 | 0x08 | 0x20, 0o644, 0);
      try {
        const converter = Cc[
          "@mozilla.org/intl/converter-output-stream;1"
        ].createInstance(Ci.nsIConverterOutputStream);
        converter.init(stream, "UTF-8");
        converter.writeString(text);
        converter.close(); // closes the underlying stream too
      } catch (error) {
        try {
          stream.close();
        } catch {
          // Already closed by the converter.
        }
        throw error;
      }
      tmpFile.moveTo(null, STATE_FILENAME);
      this.finalSaveDone = true;
      return true;
    } catch (error) {
      console.error("Sherry: synchronous tracker-state save failed", error);
      return false;
    }
  }

  async load() {
    try {
      const path = PathUtils.join(PathUtils.localProfileDir, STATE_FILENAME);
      // Size ceiling before the read, not just at parse: a state file
      // far larger than bounded state can serialize to is corrupt or
      // hostile, and must not be pulled into memory whole. A stat
      // failure (first run, missing file) falls through to the read,
      // whose own failure starts fresh; parseTrackerState re-checks.
      try {
        const { size } = await IOUtils.stat(path);
        if (size > MAX_TRACKER_STATE_CHARS) {
          console.error("Sherry: tracker state file oversized, starting fresh");
          return;
        }
      } catch {
        // No file yet, or stat unavailable: let the read decide.
      }
      const raw = await IOUtils.readUTF8(path);
      this.state = parseTrackerState(raw, { baseDomain });
      pruneState(this.state);
      try {
        const parsed = JSON.parse(raw);
        if (Number.isFinite(parsed?.cdnServed)) {
          this.cdnServed = Math.min(
            Number.MAX_SAFE_INTEGER,
            Math.max(0, Math.floor(parsed.cdnServed)),
          );
        }
      } catch {
        // Already handled by parseTrackerState.
      }
    } catch {
      // First run, or the file is unreadable: start fresh.
    } finally {
      this.loaded = true;
    }
  }

  scheduleSave() {
    // Any scheduled save persists lastSeen along with everything else,
    // so it resets the lastSeen flush clock below.
    this.lastSeenSaveAt = Date.now();
    if (this.saveTimer) return;
    this.saveTimer = lazy.setTimeout(() => {
      this.saveTimer = 0;
      this.save().catch(console.error);
    }, SAVE_DELAY_MS);
  }

  /**
   * Schedules a save purely to persist refreshed lastSeen timestamps,
   * at most once per LAST_SEEN_SAVE_INTERVAL_MS. Requests that teach
   * something new schedule a save immediately and reset this clock, so
   * the on-disk lastSeen is never more than about one interval behind
   * while browsing is active.
   */
  maybeScheduleLastSeenSave() {
    if (Date.now() - this.lastSeenSaveAt < LAST_SEEN_SAVE_INTERVAL_MS) return;
    this.scheduleSave();
  }

  async save() {
    if (this.saving) {
      this.saveDirty = true;
      return this.saving;
    }
    this.saving = (async () => {
      try {
        do {
          // The synchronous shutdown save already wrote the final state;
          // do not overwrite it with another async snapshot.
          if (this.finalSaveDone) break;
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

  observe(subject, topic, data) {
    if (topic === "profile-before-change") {
      this.shutdown();
      return;
    }
    if (topic === "last-pb-context-exited") {
      // No private window remains: its learned state goes with it.
      this.privateState = createTrackerState();
      return;
    }
    if (topic === "nsPref:changed" && data === PREF_TOR) {
      // Either direction: Tor learning must not carry across the toggle.
      this.torState = createTrackerState();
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

  /** The tracker state a request learns into and is judged by. */
  stateFor(info) {
    if (info.ephemeralKind === "tor") return this.torState;
    if (info.ephemeralKind === "private") return this.privateState;
    return this.state;
  }

  /**
   * { firstParty, thirdParty, thirdPartyHost, ephemeral, ephemeralKind }
   * for a third-party http(s) subresource, else null.
   * firstParty/thirdParty are registrable domains (state keys);
   * thirdPartyHost is the full host, kept for the cookie-block
   * yellowlist check.
   */
  requestInfo(channel) {
    const loadInfo = channel.loadInfo;
    if (!loadInfo) return null;
    if (loadInfo.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_DOCUMENT) {
      return null;
    }

    const uri = channel.URI;
    if (!uri || (uri.scheme !== "http" && uri.scheme !== "https")) return null;
    const thirdPartyHost = normalizeHost(uri.host);
    if (!thirdPartyHost) return null;
    const thirdParty = domainKey(thirdPartyHost, baseDomain);

    const principal = loadInfo.topLevelPrincipal || loadInfo.loadingPrincipal;
    if (!principal || principal.isSystemPrincipal) return null;
    let host;
    try {
      host = principal.host;
    } catch {
      return null;
    }
    const firstParty = domainKey(host, baseDomain);
    if (!firstParty || firstParty === thirdParty) return null;
    const kind = ephemeralKind(loadInfo);
    return {
      firstParty,
      thirdParty,
      thirdPartyHost,
      ephemeral: kind !== null,
      ephemeralKind: kind,
    };
  }

  onRequest(channel) {
    const info = this.requestInfo(channel);
    if (!info) return;

    if (prefEnabled(PREF_CDN) && isEligibleCdnChannel(channel)) {
      const match = matchLocalResource(channel.URI.spec);
      if (match) {
        try {
          if (interceptCdnRequest(channel, match)) {
            // Served from the bundle; the CDN never saw this request.
            if (!info.ephemeral) {
              this.cdnServed += 1;
              this.scheduleSave();
            }
            return;
          }
          // No verified local copy: fall through and treat the request as a
          // normal third-party request (tracker learning/blocking applies).
        } catch (error) {
          // Interception failed before taking over (interceptCdnRequest
          // throws only before the listener is installed). Strip cookies
          // and fall through to tracker learning/blocking below instead
          // of returning: an exception here must not become a way for a
          // known tracker on a CDN host to skip the block decision. If
          // the domain is allowed, the response fallback may still
          // replace the body.
          console.error("Sherry: CDN interception failed, falling back", error);
          try {
            channel.setEmptyRequestHeader("Cookie");
          } catch {
            // Header already gone.
          }
        }
      }
    }

    if (!prefEnabled(PREF_TRACKERS)) return;

    let cookies = false;
    try {
      cookies = channel.getRequestHeader("Cookie") !== "";
    } catch {
      // No Cookie header.
    }

    // Normal, private and Tor requests each learn into and are judged
    // by their own state; only the normal one is ever persisted.
    const state = this.stateFor(info);
    const prev = state.domains[info.thirdParty];
    const isNewSite = !prev || !prev.sites.includes(info.firstParty);
    const isNewCookie = cookies && (!prev || !prev.cookies);
    recordRequest(state, {
      firstParty: info.firstParty,
      thirdParty: info.thirdPartyHost,
      cookies,
      baseDomain,
    });
    let mutated = isNewSite || isNewCookie;

    const action = getAction(state, info.thirdPartyHost, { baseDomain });
    if (action === "block") {
      channel.cancel(Cr.NS_BINDING_ABORTED);
      recordBlocked(state, info.thirdPartyHost, { baseDomain });
      mutated = true;
    } else if (action === "cookieblock") {
      try {
        channel.setEmptyRequestHeader("Cookie");
      } catch {
        // Header already gone.
      }
      recordBlocked(state, info.thirdPartyHost, { cookieBlocked: true, baseDomain });
      mutated = true;
    }
    if (!info.ephemeral) {
      if (mutated) this.scheduleSave();
      else this.maybeScheduleLastSeenSave();
    }
  }

  onResponse(channel) {
    const info = this.requestInfo(channel);
    if (!info) return;

    if (prefEnabled(PREF_CDN) && isEligibleCdnChannel(channel)) {
      const match = matchLocalResource(channel.URI.spec);
      if (match) {
        try {
          if (replaceResponseWithLocalCdn(channel, match)) {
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
          }
          // Non-2xx or unverified bundle: fall through to tracker handling.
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

    const state = this.stateFor(info);
    const prev = state.domains[info.thirdParty];
    const isNewSite = !prev || !prev.sites.includes(info.firstParty);
    const isNewCookie = !prev || !prev.cookies;
    recordRequest(state, {
      firstParty: info.firstParty,
      thirdParty: info.thirdPartyHost,
      cookies: true,
      baseDomain,
    });
    const mutated = isNewSite || isNewCookie;

    // Strip for cookieblock and block alike: this very response may be
    // the one that crossed the threshold, and no request-phase cancel
    // ever had a chance to stop its Set-Cookie (stripsResponseCookies).
    if (stripsResponseCookies(getAction(state, info.thirdPartyHost, { baseDomain }))) {
      try {
        channel.setResponseHeader("Set-Cookie", "", false);
      } catch {
        // Header already gone.
      }
    }
    if (!info.ephemeral) {
      if (mutated) this.scheduleSave();
      else this.maybeScheduleLastSeenSave();
    }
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

  /** Resolves once persisted state has loaded, so a toggle or list read
   * cannot race the load and be overwritten by it. */
  async whenReady() {
    if (this.ready) await this.ready;
  }

  async listDomains() {
    await this.whenReady();
    this.maybePrune();
    return listTrackerDomains(this.state);
  }

  /**
   * Applies a user allowance for a host or registrable domain and persists
   * it. Returns { domain, allowed, action } where domain is the
   * registrable-domain key the allowance applies to and action is what
   * happens now ("allow", or "block"/"cookieblock" once un-allowed and
   * still over the threshold), or null for an empty domain.
   */
  async setAllowed(domain, allowed) {
    await this.whenReady();
    const entry = setDomainAllowed(this.state, domain, allowed, { baseDomain });
    if (!entry) return null;
    this.scheduleSave();
    const action = entry.allowed
      ? "allow"
      : scoreDomain(entry) < DEFAULT_BLOCK_THRESHOLD
        ? "allow"
        : entry.cookieBlockOnly
          ? "cookieblock"
          : "block";
    return {
      domain: domainKey(domain, baseDomain),
      allowed: entry.allowed,
      action,
    };
  }
}

let service = null;

/** Registers the service once per process. Safe to call from every window. */
export function ensurePrivacyService() {
  if (service) return service;
  service = new PrivacyService();
  service.ready = service.init().catch(console.error);
  return service;
}

/** Stats for the Start Page. Returns zeros before the service has started. */
export function getPrivacyStats() {
  return service ? service.getStats() : { ...EMPTY_STATS };
}

/**
 * Start Page message names for tracker-domain management. The patch that
 * answers Start Page messages (0015, AboutNewTabParent +
 * RemotePageAccessManager) must allowlist both names for RPMSendQuery and
 * forward them to getTrackerDomains()/setTrackerAllowed() below.
 */
export const TRACKER_DOMAINS_MESSAGE = "Sherry:FetchTrackerDomains";
export const SET_TRACKER_ALLOWED_MESSAGE = "Sherry:SetTrackerAllowed";

/**
 * Backend for "Sherry:FetchTrackerDomains" (RPMSendQuery, no payload).
 * Resolves to { domains: [...] } with one entry per domain at or over the
 * block threshold — blocked, cookie-blocked and user-allowed alike:
 *   { domain, action: "block"|"cookieblock"|"allow", allowed,
 *     cookieBlockOnly, score, sites: [first-party registrable domains],
 *     cookies, blocked, lastSeen }
 * `domain` is the registrable domain (eTLD+1, punycode); pass it back
 * unchanged to setTrackerAllowed. Sorted by blocked count, then domain.
 */
export async function getTrackerDomains() {
  const domains = await ensurePrivacyService().listDomains();
  return { domains };
}

/**
 * Validates a domain coming from the Start Page: a host (as returned by
 * getTrackerDomains) or a full URL. Returns the normalized host, or "".
 */
function parseDomainInput(value) {
  if (typeof value !== "string") return "";
  let host = value.trim();
  if (host.includes("://")) {
    try {
      host = new URL(host).hostname;
    } catch {
      return "";
    }
  } else if (host.startsWith("[")) {
    // Bracketed IPv6, with or without a port: "[::1]:8080"
    try {
      host = new URL(`https://${host.split("/")[0]}`).hostname;
    } catch {
      return "";
    }
  } else if ((host.match(/:/g) ?? []).length > 1) {
    // Bare IPv6 as listTrackerDomains reports it ("::1"): the
    // host:port split below would mangle it, so parse it bracketed.
    try {
      host = new URL(`https://[${host.split("/")[0]}]`).hostname;
    } catch {
      return "";
    }
  } else {
    host = host.split("/")[0].split(":")[0];
  }
  host = normalizeHost(host);
  if (!host || host.length > 253) return "";
  if (host.includes(":")) return host; // IPv6 literal, validated by parsing
  const label = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
  if (!host.split(".").every((part) => part.length <= 63 && label.test(part))) return "";
  return host;
}

/**
 * Backend for "Sherry:SetTrackerAllowed" (RPMSendQuery,
 * payload { domain: string, allowed: boolean }). The allowance applies to
 * the whole registrable domain and is persisted to sherry-trackers.json.
 * Resolves to { domain, allowed, action } (see PrivacyService.setAllowed),
 * or null when the payload is invalid; the caller should then re-fetch
 * "Sherry:FetchTrackerDomains" rather than trusting local UI state.
 */
export async function setTrackerAllowed(domain, allowed) {
  if (typeof allowed !== "boolean") return null;
  const host = parseDomainInput(domain);
  if (!host) return null;
  return ensurePrivacyService().setAllowed(host, allowed);
}
