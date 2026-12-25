import { useEffect, useLayoutEffect, useState } from "react";
import { applySherryPrefs, attachFocusModalityTracker } from "@chrome/scripts/sherry-prefs.mjs";
import { Backdrop, CustomizeStartPage, StartPage } from "./StartPage.jsx";
import {
  checkForUpdateNow,
  fetchContainers,
  fetchPrivacyStats,
  fetchTrackersBlocked,
  fetchUpdate,
  flushSliderPrefs,
  openContainerSettings,
  openContainerTab,
  openPrivacyReport,
  readPrefs,
  writePref,
} from "./firefox.js";

// The end of a drag or key press, and the page going away
const FLUSH_EVENTS = ["pointerup", "change", "blur", "pagehide", "visibilitychange"];

const samePrefs = (a, b) => Object.keys(b).every((key) => Object.is(a[key], b[key]));

/** The Start Page alone: Firefox draws the window, toolbar and tabs around it. */
export default function EmbeddedStartPage() {
  const [prefs, setPrefs] = useState(readPrefs);
  const [trackersBlocked, setTrackersBlocked] = useState(0);
  const [privacyStats, setPrivacyStats] = useState(null);
  const [containers, setContainers] = useState([]);
  const [currentUserContextId, setCurrentUserContextId] = useState(0);
  const [update, setUpdate] = useState(null);
  // The last Check Now: null, { status: "checking" } or its result
  const [updateCheck, setUpdateCheck] = useState(null);
  const [showCustomize, setShowCustomize] = useState(false);

  useLayoutEffect(() => {
    applySherryPrefs(document.documentElement, prefs);
  }, [prefs]);

  useEffect(() => attachFocusModalityTracker(window), []);

  useEffect(() => {
    // Capturing on window also sees blur, which does not bubble
    for (const type of FLUSH_EVENTS) window.addEventListener(type, flushSliderPrefs, true);
    return () => {
      for (const type of FLUSH_EVENTS) window.removeEventListener(type, flushSliderPrefs, true);
      flushSliderPrefs();
    };
  }, []);

  useEffect(() => {
    const loadTrackers = () => fetchTrackersBlocked().then(setTrackersBlocked, console.error);
    const loadPrivacy = () => fetchPrivacyStats().then(setPrivacyStats, console.error);
    const loadContainers = () =>
      fetchContainers().then((result) => {
        setContainers(result?.containers ?? []);
        setCurrentUserContextId(result?.currentUserContextId ?? 0);
      }, console.error);
    const loadUpdate = () => fetchUpdate().then(setUpdate, console.error);
    // Firefox preloads the next new tab in the background, so by the time it is
    // shown the prefs and the count may be out of date
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const next = readPrefs();
      setPrefs((prev) => (samePrefs(prev, next) ? prev : next));
      loadTrackers();
      loadPrivacy();
      loadContainers();
      loadUpdate();
    };
    loadTrackers();
    loadPrivacy();
    loadContainers();
    loadUpdate();
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const updatePref = (key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
    const written = writePref(key, value);
    // "Skipped in Tor mode" and the like no longer describe the new mode
    if (key === "torEnabled") setUpdateCheck((prev) => (prev?.status === "checking" ? prev : null));
    // The parent process reads the pref, so ask only once it is written
    if (key === "updateCheckEnabled" && value) {
      written.then(fetchUpdate).then(setUpdate).catch(console.error);
    } else {
      written.catch(console.error);
    }
  };

  const checkNow = async () => {
    setUpdateCheck({ status: "checking" });
    try {
      const result = await checkForUpdateNow();
      setUpdateCheck(result);
      if (result.status === "available") setUpdate(result);
      if (result.status === "latest") setUpdate(null);
    } catch (error) {
      console.error(error);
      setUpdateCheck({ status: "error" });
    }
  };

  return (
    <div className="embedded">
      <Backdrop />
      <main className="viewport">
        <StartPage
          trackersBlocked={trackersBlocked}
          privacyStats={privacyStats}
          containers={containers}
          currentUserContextId={currentUserContextId}
          update={prefs.updateCheckEnabled && !prefs.torEnabled ? update : null}
          onOpenPrivacyReport={openPrivacyReport}
          onOpenContainer={openContainerTab}
          onOpenContainerSettings={openContainerSettings}
        />
      </main>
      <CustomizeStartPage
        open={showCustomize}
        onToggle={() => setShowCustomize((v) => !v)}
        prefs={prefs}
        onChange={updatePref}
        updateCheck={updateCheck}
        onCheckUpdate={checkNow}
      />
    </div>
  );
}
