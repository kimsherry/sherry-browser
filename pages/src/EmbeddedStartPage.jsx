import { useEffect, useLayoutEffect, useState } from "react";
import { applySherryPrefs, attachFocusModalityTracker } from "@chrome/scripts/sherry-prefs.mjs";
import { Backdrop, CustomizeStartPage, StartPage } from "./StartPage.jsx";
import {
  fetchTrackersBlocked,
  flushSliderPrefs,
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
    // Firefox preloads the next new tab in the background, so by the time it is
    // shown the prefs and the count may be out of date
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const next = readPrefs();
      setPrefs((prev) => (samePrefs(prev, next) ? prev : next));
      loadTrackers();
    };
    loadTrackers();
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const updatePref = (key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
    writePref(key, value).catch(console.error);
  };

  return (
    <div className="embedded">
      <Backdrop />
      <main className="viewport">
        <StartPage trackersBlocked={trackersBlocked} onOpenPrivacyReport={openPrivacyReport} />
      </main>
      <CustomizeStartPage
        open={showCustomize}
        onToggle={() => setShowCustomize((v) => !v)}
        prefs={prefs}
        onChange={updatePref}
      />
    </div>
  );
}
