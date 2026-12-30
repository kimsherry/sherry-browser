import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { applySherryPrefs, attachFocusModalityTracker } from "@chrome/scripts/sherry-prefs.mjs";
import {
  PREVIEW_PRIVACY_STATS,
  PREVIEW_TRACKERS_BLOCKED,
  previewContainers,
  previewTrackerDomains,
} from "./preview-data.js";
import { Backdrop, CustomizeStartPage, StartPage } from "./StartPage.jsx";
import { t } from "./strings.js";
import {
  checkForUpdateNow,
  fetchContainers,
  fetchPrivacyStats,
  fetchTrackerDomains,
  fetchTrackersBlocked,
  fetchUpdate,
  flushSliderPrefs,
  hasBrowserBridge,
  openContainerSettings,
  openContainerTab,
  openPrivacyReport,
  readPrefs,
  setTrackerAllowed,
  writePref,
} from "./firefox.js";

// The end of a drag or key press, and the page going away
const FLUSH_EVENTS = ["pointerup", "change", "blur", "pagehide", "visibilitychange"];

const samePrefs = (a, b) => Object.keys(b).every((key) => Object.is(a[key], b[key]));

// Parent-process data as a state, so loading, failure and a real zero (or an
// empty list) never look alike: { status: "loading" | "ready" | "error", value }
const loadingState = (value) => ({ status: "loading", value });
const readyState = (value) => ({ status: "ready", value });
const errorState = (value) => ({ status: "error", value });

/** The Start Page alone: Firefox draws the window, toolbar and tabs around it. */
export default function EmbeddedStartPage() {
  // Without the bridge this is the dev-server preview (?embedded=1): sample
  // data under a preview banner, browser-only actions disabled, and local
  // state left alone instead of "refreshed" back to defaults
  const bridge = hasBrowserBridge;
  const [prefs, setPrefs] = useState(readPrefs);
  const [trackersBlocked, setTrackersBlocked] = useState(() =>
    bridge ? loadingState(0) : readyState(PREVIEW_TRACKERS_BLOCKED),
  );
  const [privacyStats, setPrivacyStats] = useState(() =>
    bridge ? loadingState(null) : readyState(PREVIEW_PRIVACY_STATS),
  );
  const [containers, setContainers] = useState(() =>
    bridge
      ? loadingState({ containers: [], currentUserContextId: 0 })
      : readyState({ containers: previewContainers(t), currentUserContextId: 0 }),
  );
  const [trackerDomains, setTrackerDomains] = useState(() =>
    bridge ? loadingState([]) : readyState(previewTrackerDomains()),
  );
  const [trackerNotice, setTrackerNotice] = useState("");
  const [pendingDomains, setPendingDomains] = useState(() => new Set());
  const [update, setUpdate] = useState(null);
  // The last Check Now: null, { status: "checking" } or its result
  const [updateCheck, setUpdateCheck] = useState(null);
  const [prefError, setPrefError] = useState("");
  const [pendingPrefs, setPendingPrefs] = useState(() => new Set());
  const [showCustomize, setShowCustomize] = useState(false);
  const [previewFavoriteNotice, setPreviewFavoriteNotice] = useState("");
  // Bumped when the OS color scheme flips, so the blur gate (which reads
  // the resolved system theme) is recomputed even though no pref changed
  const [osThemeTick, setOsThemeTick] = useState(0);

  // Generation numbers: a response that arrives after a newer request (or
  // after the mode it was asked in changed) is dropped, not displayed
  const loadGenRef = useRef(0);
  const updateGenRef = useRef(0);
  const trackerGenRef = useRef(0);
  const containersGenRef = useRef(0);
  // Last values known to be stored, and per-key write generations, for
  // rolling a failed pref write back without clobbering a newer one
  const confirmedPrefsRef = useRef(prefs);
  const prefWriteGenRef = useRef(new Map());
  const pendingPrefKeysRef = useRef(new Map()); // key -> writes in flight

  useLayoutEffect(() => {
    applySherryPrefs(document.documentElement, prefs);
  }, [prefs, osThemeTick]);

  useEffect(() => attachFocusModalityTracker(window), []);

  // System theme + 100% opacity: an OS flip changes whether the glass is
  // opaque, so the blur gate must be recomputed on the flip itself
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setOsThemeTick((tick) => tick + 1);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  // A pref failure is announced, then goes away on its own instead of
  // sitting over the page until the next successful write
  useEffect(() => {
    if (!prefError) return;
    const timer = window.setTimeout(() => setPrefError(""), 8000);
    return () => window.clearTimeout(timer);
  }, [prefError]);

  useEffect(() => {
    if (!previewFavoriteNotice) return;
    const timer = window.setTimeout(() => setPreviewFavoriteNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [previewFavoriteNotice]);

  useEffect(() => {
    // Capturing on window also sees blur, which does not bubble
    const flush = () => flushSliderPrefs();
    for (const type of FLUSH_EVENTS) window.addEventListener(type, flush, true);
    return () => {
      for (const type of FLUSH_EVENTS) window.removeEventListener(type, flush, true);
      flushSliderPrefs();
    };
  }, []);

  const loadContainers = () => {
    const gen = ++containersGenRef.current;
    fetchContainers().then(
      (result) =>
        gen === containersGenRef.current &&
        setContainers(
          readyState({
            containers: result.containers,
            currentUserContextId: result.currentUserContextId ?? 0,
          }),
        ),
      (error) => {
        console.error(error);
        if (gen === containersGenRef.current) setContainers((prev) => errorState(prev.value));
      },
    );
  };

  // Asks the parent for the update banner again. A failed check clears the
  // banner instead of leaving a stale download link standing: the last
  // answer no longer describes what is known
  const refreshUpdate = () => {
    const gen = ++updateGenRef.current;
    fetchUpdate().then(
      (result) => gen === updateGenRef.current && setUpdate(result),
      (error) => {
        console.error(error);
        if (gen === updateGenRef.current) setUpdate(null);
      },
    );
  };

  useEffect(() => {
    if (!bridge) return;
    const loadAll = () => {
      const gen = ++loadGenRef.current;
      const current = () => gen === loadGenRef.current;
      fetchTrackersBlocked().then(
        (count) => current() && setTrackersBlocked(readyState(count)),
        (error) => {
          console.error(error);
          if (current()) setTrackersBlocked((prev) => errorState(prev.value));
        },
      );
      fetchPrivacyStats().then(
        (stats) => current() && setPrivacyStats(readyState(stats)),
        (error) => {
          console.error(error);
          if (current()) setPrivacyStats((prev) => errorState(prev.value));
        },
      );
      loadContainers();
      const trackerGen = ++trackerGenRef.current;
      fetchTrackerDomains().then(
        (domains) => trackerGen === trackerGenRef.current && setTrackerDomains(readyState(domains)),
        (error) => {
          console.error(error);
          if (trackerGen === trackerGenRef.current) {
            setTrackerDomains((prev) => errorState(prev.value));
          }
        },
      );
      refreshUpdate();
    };
    // Firefox preloads the next new tab in the background, so by the time it is
    // shown the prefs and the counts may be out of date
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const next = readPrefs();
      // A pref whose write is still in flight keeps its optimistic value;
      // the stored one is about to change under it
      for (const key of pendingPrefKeysRef.current.keys()) {
        next[key] = confirmedPrefsRef.current[key];
      }
      confirmedPrefsRef.current = { ...confirmedPrefsRef.current, ...next };
      setPrefs((prev) => {
        const merged = { ...next };
        for (const key of pendingPrefKeysRef.current.keys()) merged[key] = prev[key];
        return samePrefs(prev, merged) ? prev : merged;
      });
      loadAll();
    };
    loadAll();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      loadGenRef.current++;
      updateGenRef.current++;
      trackerGenRef.current++;
      containersGenRef.current++;
    };
  }, []);

  const markPendingPref = (key, pending) => {
    const count = (pendingPrefKeysRef.current.get(key) ?? 0) + (pending ? 1 : -1);
    if (count > 0) pendingPrefKeysRef.current.set(key, count);
    else pendingPrefKeysRef.current.delete(key);
    setPendingPrefs(new Set(pendingPrefKeysRef.current.keys()));
  };

  const updatePref = async (key, value) => {
    const gen = (prefWriteGenRef.current.get(key) ?? 0) + 1;
    prefWriteGenRef.current.set(key, gen);
    const isLatest = () => prefWriteGenRef.current.get(key) === gen;
    setPrefError("");
    markPendingPref(key, true);
    // Tor is not shown as on (or off) until the write lands: a toggle that
    // looks enabled while traffic is not proxied is worse than a slow one
    if (key !== "torEnabled") setPrefs((prev) => ({ ...prev, [key]: value }));
    // "Skipped in Tor mode" and the like no longer describe the new mode, and
    // a check still in flight was asked in the old one. The hero banner is
    // cleared on either toggle too: turning Tor off again must not resurrect
    // the pre-Tor link without a fresh check (one runs below, once the
    // write lands), and a failed write must not bring it back either
    if (key === "torEnabled" || key === "updateCheckEnabled") {
      updateGenRef.current++;
      setUpdateCheck(null);
      setUpdate(null);
    }
    try {
      await writePref(key, value);
    } catch (error) {
      console.error(error);
      markPendingPref(key, false);
      if (isLatest()) {
        // Put the UI back to the last stored value and say so
        setPrefs((prev) => ({ ...prev, [key]: confirmedPrefsRef.current[key] }));
        setPrefError(t.prefSaveFailed);
        // The banner was cleared for the mode that never landed; ask again
        // under the mode that is actually stored, if checks are allowed
        if (
          (key === "torEnabled" || key === "updateCheckEnabled") &&
          confirmedPrefsRef.current.updateCheckEnabled &&
          !confirmedPrefsRef.current.torEnabled
        ) {
          refreshUpdate();
        }
      }
      return;
    }
    markPendingPref(key, false);
    if (!isLatest()) return;
    confirmedPrefsRef.current = { ...confirmedPrefsRef.current, [key]: value };
    if (key === "torEnabled") setPrefs((prev) => ({ ...prev, torEnabled: value }));
    // The parent process reads the pref, so ask only once it is written.
    // Turning Tor off re-asks as well: the banner was cleared when Tor went
    // on (and again on this toggle), so only a fresh answer can bring it back
    if (
      (key === "updateCheckEnabled" && value && !confirmedPrefsRef.current.torEnabled) ||
      (key === "torEnabled" && !value && confirmedPrefsRef.current.updateCheckEnabled)
    ) {
      refreshUpdate();
    }
  };

  const checkNow = async () => {
    if (!prefs.updateCheckEnabled) {
      setUpdateCheck({ status: "disabled" });
      return;
    }
    const gen = ++updateGenRef.current;
    setUpdateCheck({ status: "checking" });
    try {
      const result = await checkForUpdateNow();
      if (gen !== updateGenRef.current) return;
      setUpdateCheck(result);
      // Only a fresh "available" keeps the hero banner. Every other answer
      // — latest, none, prerelease, disabled, Tor, and error above all —
      // replaces whatever older link was standing there
      setUpdate(result.status === "available" ? result : null);
    } catch (error) {
      console.error(error);
      if (gen === updateGenRef.current) {
        setUpdateCheck({ status: "error" });
        setUpdate(null);
      }
    }
  };

  const reloadTrackerDomains = async () => {
    const gen = ++trackerGenRef.current;
    try {
      const domains = await fetchTrackerDomains();
      if (gen === trackerGenRef.current) setTrackerDomains(readyState(domains));
      return true;
    } catch (error) {
      console.error(error);
      if (gen === trackerGenRef.current) setTrackerDomains((prev) => errorState(prev.value));
      return false;
    }
  };

  const toggleTrackerDomain = async (domain, allowed) => {
    if (!bridge) {
      // Preview sample data: the toggle works, it just persists nowhere
      setTrackerDomains((prev) => ({
        ...prev,
        value: prev.value.map((entry) =>
          entry.domain === domain
            ? {
                ...entry,
                allowed,
                action: allowed ? "allow" : entry.cookieBlockOnly ? "cookieblock" : "block",
              }
            : entry,
        ),
      }));
      return;
    }
    if (pendingDomains.has(domain)) return;
    // A refresh already in flight must not overwrite the optimistic toggle
    trackerGenRef.current++;
    setTrackerNotice("");
    setPendingDomains((prev) => new Set(prev).add(domain));
    setTrackerDomains((prev) => ({
      ...prev,
      value: prev.value.map((entry) =>
        entry.domain === domain
          ? { ...entry, allowed, action: allowed ? "allow" : entry.cookieBlockOnly ? "cookieblock" : "block" }
          : entry,
      ),
    }));
    try {
      const result = await setTrackerAllowed(domain, allowed);
      if (result === null) {
        // The parent rejected the payload: trust a fresh list, not local
        // state — and only claim a reload when one actually landed
        const reloaded = await reloadTrackerDomains();
        setTrackerNotice(reloaded ? t.trackerToggleFailed : t.trackerToggleReloadFailed);
      } else {
        setTrackerDomains((prev) => ({
          ...prev,
          value: prev.value.map((entry) =>
            entry.domain === domain
              ? { ...entry, allowed: result.allowed, action: result.action }
              : entry,
          ),
        }));
      }
    } catch (error) {
      console.error(error);
      // Roll the toggle back to what the parent still holds
      const reloaded = await reloadTrackerDomains();
      if (!reloaded) {
        // Roll both fields back, not just the toggle: the action label
        // must not keep describing the change that never landed
        setTrackerDomains((prev) => ({
          ...prev,
          value: prev.value.map((entry) =>
            entry.domain === domain
              ? {
                  ...entry,
                  allowed: !allowed,
                  action: !allowed
                    ? "allow"
                    : entry.cookieBlockOnly
                      ? "cookieblock"
                      : "block",
                }
              : entry,
          ),
        }));
      }
      setTrackerNotice(reloaded ? t.trackerToggleFailed : t.trackerToggleReloadFailed);
    } finally {
      setPendingDomains((prev) => {
        const next = new Set(prev);
        next.delete(domain);
        return next;
      });
    }
  };

  return (
    <div className={bridge ? "embedded" : "embedded preview"}>
      <Backdrop />
      {!bridge && (
        <p className="preview-note" role="status">
          {previewFavoriteNotice || t.previewOnly}
        </p>
      )}
      <main className="viewport">
        <StartPage
          trackersBlocked={trackersBlocked}
          privacyStats={privacyStats}
          containers={containers}
          trackerDomains={trackerDomains}
          trackerNotice={trackerNotice}
          pendingDomains={pendingDomains}
          onToggleTrackerDomain={toggleTrackerDomain}
          onRetryTrackerDomains={bridge ? reloadTrackerDomains : undefined}
          onRetryContainers={bridge ? loadContainers : undefined}
          update={prefs.updateCheckEnabled && !prefs.torEnabled ? update : null}
          // In the preview a favorite must not really navigate away from
          // the sample page; say so instead. With the bridge the tiles
          // stay real links, as Firefox expects
          onOpen={bridge ? undefined : () => setPreviewFavoriteNotice(t.previewFavoriteNote)}
          onOpenPrivacyReport={bridge ? openPrivacyReport : undefined}
          onOpenContainer={bridge ? openContainerTab : undefined}
          onOpenContainerSettings={bridge ? openContainerSettings : undefined}
        />
      </main>
      {prefError && !showCustomize && (
        <p className="pref-error" role="alert">
          {prefError}
        </p>
      )}
      <CustomizeStartPage
        open={showCustomize}
        preview={!bridge}
        onToggle={() => setShowCustomize((v) => !v)}
        prefs={prefs}
        onChange={updatePref}
        pendingPrefs={pendingPrefs}
        prefError={prefError}
        updateCheck={updateCheck}
        onCheckUpdate={bridge ? checkNow : undefined}
      />
    </div>
  );
}
