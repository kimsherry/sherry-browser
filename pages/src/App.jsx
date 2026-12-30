import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  SHERRY_DEFAULT_PREFS,
  applySherryPrefs,
  attachFocusModalityTracker,
} from "@chrome/scripts/sherry-prefs.mjs";
import { makeTabId, resolveAddressInput } from "./address.js";
import { toHref } from "./favorites.js";
import Icon from "./Icon.jsx";
import {
  PREVIEW_PRIVACY_STATS,
  PREVIEW_TRACKERS_BLOCKED,
  previewContainers,
  previewTrackerDomains,
} from "./preview-data.js";
import { Backdrop, CustomizeStartPage, StartPage } from "./StartPage.jsx";
import { t } from "./strings.js";

// Each tab carries its own history stack, so Back/Forward move within the
// tab the way a browser's do instead of being decorative
const historyEntry = ({ url, title, icon }) => ({ url, title, icon });
const makeTab = (tab) => ({ ...tab, history: [historyEntry(tab)], historyIndex: 0 });

const INITIAL_TABS = [
  { id: "start", title: "Sherry", url: "about:newtab", icon: "compass", userContextId: 0 },
  {
    id: "dev",
    title: "Apple Developer",
    url: "developer.apple.com",
    icon: "code",
    userContextId: 0,
  },
  { id: "verge", title: "The Verge", url: "theverge.com", icon: "article", userContextId: 0 },
].map(makeTab);

export default function App() {
  const [prefs, setPrefs] = useState({
    ...SHERRY_DEFAULT_PREFS,
    tabLayout: "horizontal", // "horizontal" | "vertical"
  });
  const [tabs, setTabs] = useState(INITIAL_TABS);
  const [activeId, setActiveId] = useState("start");
  const [urlInput, setUrlInput] = useState("");
  const [showCustomize, setShowCustomize] = useState(false);
  const [showTabOverview, setShowTabOverview] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const overviewButtonRef = useRef(null);
  const overviewRef = useRef(null);
  const shareTimerRef = useRef(0);
  // Both tab strips stay mounted and cross-fade inside animated slots, so
  // the body is pushed instead of jumping. While they move, neither strip
  // takes pointer events (invisible means unclickable)
  const [layoutTransitioning, setLayoutTransitioning] = useState(false);
  const layoutTimerRef = useRef(0);
  // Focus inside the outgoing strip, to hand to the same tab in the
  // incoming one instead of dropping it to <body>
  const layoutFocusRef = useRef(null);
  const [trackerDomains, setTrackerDomains] = useState(previewTrackerDomains);
  const [containers] = useState(() => previewContainers(t));
  // Address-bar drafts, kept per tab so typing survives switching away
  // (and back) instead of being overwritten by the tab's stored URL
  const urlDraftsRef = useRef(new Map());
  // Bumped when the OS color scheme flips, so the blur gate (which reads
  // the resolved system theme) is recomputed even though no pref changed
  const [osThemeTick, setOsThemeTick] = useState(0);

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const isStartPage = activeTab.url === "about:newtab";

  // Before paint, like the embedded page: a passive effect would show one
  // frame in the stylesheet's default theme/glass before the prefs land
  useLayoutEffect(() => {
    applySherryPrefs(document.documentElement, prefs);
  }, [prefs, osThemeTick]);

  useEffect(() => {
    return attachFocusModalityTracker(window);
  }, []);

  // System theme + 100% opacity: the blur gate depends on whether the OS
  // currently resolves light, so an OS flip must re-run applySherryPrefs
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setOsThemeTick((tick) => tick + 1);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  // Show the active tab's draft if it has one, else its address. Keyed on
  // the tab, not the URL: a navigation clears the draft itself (below), so
  // typing is never clobbered by an unrelated URL change
  useEffect(() => {
    setUrlInput(urlDraftsRef.current.get(activeId) ?? (isStartPage ? "" : activeTab.url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  useEffect(
    () => () => {
      window.clearTimeout(shareTimerRef.current);
      window.clearTimeout(layoutTimerRef.current);
    },
    [],
  );

  // The strips swap visibility in the same commit; restore tab focus
  // before paint so keyboard users keep their place across the switch
  useLayoutEffect(() => {
    const pending = layoutFocusRef.current;
    if (!pending) return;
    layoutFocusRef.current = null;
    const strip = document.querySelector(
      prefs.tabLayout === "vertical" ? ".sidebar" : ".tab-strip",
    );
    const tab = strip?.querySelector(`[data-tab-id="${CSS.escape(pending.tabId)}"]`);
    const target = pending.close
      ? tab?.querySelector(".tab-close")
      : tab?.querySelector('[role="tab"]');
    target?.focus({ preventScroll: true });
  }, [prefs.tabLayout]);

  // Keep the active tab on screen in both strips: with many tabs open the
  // newly added/activated one used to sit past the strip's scroll edge.
  // Scroll the strip itself (not scrollIntoView, which would also scroll
  // the page around it), smoothly unless reduced motion is preferred.
  // Runs on activation, on tab-count changes, and on layout switches —
  // the second pass lands after the slot animation settles.
  useEffect(() => {
    const scrollActiveIntoView = () => {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
      for (const selector of [".tab-strip", ".sidebar-tabs"]) {
        const strip = document.querySelector(selector);
        const tab = strip?.querySelector(
          `[data-tab-id="${CSS.escape(activeId)}"]`,
        );
        if (!strip || !tab) continue;
        const stripRect = strip.getBoundingClientRect();
        const tabRect = tab.getBoundingClientRect();
        const pad = 8;
        if (selector === ".tab-strip") {
          if (tabRect.left < stripRect.left + pad) {
            strip.scrollTo({
              left: strip.scrollLeft + (tabRect.left - stripRect.left) - pad,
              behavior,
            });
          } else if (tabRect.right > stripRect.right - pad) {
            strip.scrollTo({
              left: strip.scrollLeft + (tabRect.right - stripRect.right) + pad,
              behavior,
            });
          }
        } else if (tabRect.top < stripRect.top + pad) {
          strip.scrollTo({
            top: strip.scrollTop + (tabRect.top - stripRect.top) - pad,
            behavior,
          });
        } else if (tabRect.bottom > stripRect.bottom - pad) {
          strip.scrollTo({
            top: strip.scrollTop + (tabRect.bottom - stripRect.bottom) + pad,
            behavior,
          });
        }
      }
    };
    scrollActiveIntoView();
    const timer = window.setTimeout(scrollActiveIntoView, 200);
    return () => window.clearTimeout(timer);
  }, [activeId, tabs.length, prefs.tabLayout]);

  // The tab overview dismisses like the customize popover: Escape or a
  // press anywhere else, with focus handed back to its button on Escape
  useEffect(() => {
    if (!showTabOverview) return;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      setShowTabOverview(false);
      overviewButtonRef.current?.focus();
    };
    const closeOnOutsidePress = (event) => {
      if (overviewRef.current?.contains(event.target)) return;
      if (overviewButtonRef.current?.contains(event.target)) return;
      setShowTabOverview(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOnOutsidePress, true);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOnOutsidePress, true);
    };
  }, [showTabOverview]);

  const updatePref = (key, value) => {
    if (key === "tabLayout" && value !== prefs.tabLayout) {
      const focusedTab = document.activeElement?.closest?.('[role="tab"][data-tab-id]');
      if (focusedTab?.closest(".tab-strip, .sidebar")) {
        layoutFocusRef.current = {
          tabId: focusedTab.dataset.tabId,
          close: document.activeElement.classList.contains("tab-close"),
        };
      }
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setLayoutTransitioning(true);
        window.clearTimeout(layoutTimerRef.current);
        layoutTimerRef.current = window.setTimeout(() => setLayoutTransitioning(false), 190);
      }
    }
    setPrefs((prev) => ({ ...prev, [key]: value }));
  };

  // Navigating the active tab pushes onto its history (dropping any
  // forward entries); re-entering the same address is a reload, not a push
  const navigateActive = ({ url, title, icon }) => {
    // A real navigation ends any draft: the bar shows the new address
    urlDraftsRef.current.delete(activeId);
    setUrlInput(url === "about:newtab" ? "" : url);
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeId) return tab;
        if (tab.url === url) return { ...tab, title, icon };
        const history = [...tab.history.slice(0, tab.historyIndex + 1), { url, title, icon }];
        return { ...tab, url, title, icon, history, historyIndex: history.length - 1 };
      }),
    );
  };

  const stepHistory = (delta) => {
    const entry = activeTab.history[activeTab.historyIndex + delta];
    if (entry) {
      urlDraftsRef.current.delete(activeId);
      setUrlInput(entry.url === "about:newtab" ? "" : entry.url);
    }
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeId) return tab;
        const historyIndex = tab.historyIndex + delta;
        const entry = tab.history[historyIndex];
        return entry ? { ...tab, ...entry, historyIndex } : tab;
      }),
    );
  };

  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1;

  const shareActiveTab = async () => {
    const url = activeTab.url.startsWith("about:")
      ? window.location.href
      : toHref(activeTab.url);
    const show = (message) => {
      setShareFeedback(message);
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareFeedback(""), 2500);
    };
    try {
      if (navigator.share) {
        await navigator.share({ title: activeTab.title, url });
        return;
      }
      // No share sheet (most desktops): copying the link is the share
      await navigator.clipboard.writeText(url);
      show(t.linkCopied);
    } catch (error) {
      // Dismissing the share sheet is not a failure
      if (error?.name !== "AbortError") show(t.shareFailed);
    }
  };

  // Stable between tab changes, so the memoized StartPage can skip pref updates.
  // A link followed from a container tab stays in that container
  const openOrFocus = useCallback(
    ({ url, name, icon }) => {
      const existing = tabs.find((tab) => tab.url === url);
      if (existing) {
        setActiveId(existing.id);
        return;
      }
      const id = makeTabId();
      const userContextId = activeTab.userContextId ?? 0;
      setTabs((prev) => [...prev, makeTab({ id, title: name, url, icon, userContextId })]);
      setActiveId(id);
    },
    [tabs, activeTab],
  );

  const openPrivacyReport = useCallback(
    () => openOrFocus({ url: "about:protections", name: t.privacyReport, icon: "shield" }),
    [openOrFocus],
  );

  const openContainer = useCallback(
    (userContextId) => {
      // Preview only: re-pressing a container chip focuses its start tab
      // instead of piling up an identical new tab on every press
      const existing = tabs.find(
        (tab) => tab.url === "about:newtab" && (tab.userContextId ?? 0) === userContextId,
      );
      if (existing) {
        setActiveId(existing.id);
        return;
      }
      const id = makeTabId();
      const container = containers.find((item) => item.userContextId === userContextId);
      setTabs((prev) => [
        ...prev,
        makeTab({
          id,
          title: container ? container.name : t.defaultContainer,
          url: "about:newtab",
          icon: "compass",
          // Remembered on the tab, so the Start Page chips show this
          // container as current while the tab is active
          userContextId,
        }),
      ]);
      setActiveId(id);
    },
    [containers, tabs],
  );

  const openContainerSettings = useCallback(
    () => openOrFocus({ url: "about:preferences#containers", name: t.containers, icon: "grid" }),
    [openOrFocus],
  );

  const addNewTab = () => {
    const id = makeTabId();
    setTabs((prev) => [
      ...prev,
      makeTab({ id, title: "Sherry", url: "about:newtab", icon: "compass", userContextId: 0 }),
    ]);
    setActiveId(id);
  };

  const closeTab = (event, id, { focusTab = true } = {}) => {
    event?.stopPropagation();
    if (tabs.length === 1) return;
    const index = tabs.findIndex((tab) => tab.id === id);
    const next = tabs.filter((tab) => tab.id !== id);
    urlDraftsRef.current.delete(id);
    setTabs(next);
    if (activeId === id) {
      // The neighbour that slides into the closed tab's place (or the new
      // last tab), the way browsers pick — not always the final tab
      setActiveId(next[Math.min(index, next.length - 1)].id);
    }
    // The close button unmounts with its tab; hand focus to the tab that
    // ends up selected instead of dropping it to <body>
    if (focusTab) {
      requestAnimationFrame(() => {
        // Both strips are mounted; only the visible one can take focus
        const strip = document.querySelector(
          prefs.tabLayout === "vertical" ? ".sidebar" : ".tab-strip",
        );
        strip?.querySelector('[role="tab"][aria-selected="true"]')?.focus();
      });
    }
  };

  // The tab is a button and the close control its sibling, never nested
  // inside role="tab". Roving tabindex: only the active tab is in the Tab
  // order; arrows/Home/End move (selecting as they go), Delete closes.
  // Both strips render every tab, so ids are per-strip.
  const renderTab = (strip) => (tab) => (
    <div
      key={tab.id}
      data-tab-id={tab.id}
      title={tab.title}
      className={`tab-item ${tab.id === activeId ? "active" : ""}`}
    >
      <button
        type="button"
        id={`${strip}-tab-${tab.id}`}
        role="tab"
        aria-selected={tab.id === activeId}
        aria-controls="tab-panel"
        tabIndex={tab.id === activeId ? 0 : -1}
        className="tab-main"
        onClick={() => setActiveId(tab.id)}
        onKeyDown={(e) => {
          if (e.key === "Delete" || e.key === "Backspace") {
            if (tabs.length > 1) {
              e.preventDefault();
              closeTab(null, tab.id);
            }
            return;
          }
          const arrows = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
          if (!(e.key in arrows) && e.key !== "Home" && e.key !== "End") return;
          e.preventDefault();
          const list = e.currentTarget.closest('[role="tablist"]');
          const items = [...list.querySelectorAll('[role="tab"]')];
          const index = items.indexOf(e.currentTarget);
          const next =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? items.length - 1
                : (index + arrows[e.key] + items.length) % items.length;
          items[next]?.focus();
          if (tabs[next]) setActiveId(tabs[next].id);
        }}
      >
        <span className="tab-icon">
          <Icon name={tab.icon} size={14} />
        </span>
        <span className="tab-title">{tab.title}</span>
      </button>
      {tabs.length > 1 && (
        <button
          type="button"
          aria-label={t.closeTab(tab.title)}
          className="tab-close"
          tabIndex={-1}
          onClick={(e) => closeTab(e, tab.id)}
        >
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  );

  return (
    <div className="stage">
      <div
        className="browser-window"
        data-tab-layout={prefs.tabLayout}
        data-layout-transitioning={layoutTransitioning || undefined}
      >
        <Backdrop />

        {/* Top Chrome Layer */}
        <div className="chrome-layer">
          <header className="topbar">
            <div className="pill-cluster">
              <button
                type="button"
                className={`pill-btn ${prefs.tabLayout === "vertical" ? "active" : ""}`}
                title={t.toggleSidebar}
                aria-label={t.toggleSidebar}
                aria-pressed={prefs.tabLayout === "vertical"}
                onClick={() =>
                  updatePref(
                    "tabLayout",
                    prefs.tabLayout === "vertical" ? "horizontal" : "vertical",
                  )
                }
              >
                <Icon name="sidebar" size={16} />
              </button>
            </div>

            <div className="pill-cluster">
              <button
                type="button"
                className="pill-btn"
                title={t.back}
                aria-label={t.back}
                disabled={!canGoBack}
                onClick={() => stepHistory(-1)}
              >
                <Icon name="back" size={16} />
              </button>
              <button
                type="button"
                className="pill-btn"
                title={t.forward}
                aria-label={t.forward}
                disabled={!canGoForward}
                onClick={() => stepHistory(1)}
              >
                <Icon name="forward" size={16} />
              </button>
            </div>

            <form
              className="urlbar"
              onSubmit={(e) => {
                e.preventDefault();
                // A domain navigates (normalized); anything else searches,
                // instead of becoming a tab titled with the raw typed text
                const target = resolveAddressInput(urlInput);
                if (!target) return;
                navigateActive(target);
              }}
            >
              <span className="urlbar-icon">
                <Icon name="search" size={15} />
              </span>
              <input
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  urlDraftsRef.current.set(activeId, e.target.value);
                }}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  // Escape abandons the draft and restores the tab's address
                  if (e.key !== "Escape") return;
                  e.preventDefault();
                  urlDraftsRef.current.delete(activeId);
                  setUrlInput(isStartPage ? "" : activeTab.url);
                  e.currentTarget.select();
                }}
                placeholder={t.search}
                aria-label={t.search}
              />
              {/* No decorative mic: it looked pressable and did nothing */}
            </form>

            <div className="pill-cluster">
              <button
                type="button"
                className="pill-btn"
                title={shareFeedback || t.share}
                aria-label={t.share}
                onClick={shareActiveTab}
              >
                <Icon name="share" size={15} />
              </button>
              <button
                type="button"
                className="pill-btn"
                title={t.newTab}
                aria-label={t.newTab}
                onClick={addNewTab}
              >
                <Icon name="plus" size={16} />
              </button>
              <button
                ref={overviewButtonRef}
                type="button"
                className={`pill-btn ${showTabOverview ? "active" : ""}`}
                title={t.tabOverview}
                aria-label={t.tabOverview}
                aria-haspopup="dialog"
                aria-expanded={showTabOverview}
                aria-controls="tab-overview"
                onClick={() => {
                  setShowCustomize(false);
                  setShowTabOverview((v) => !v);
                }}
              >
                <Icon name="tabs" size={15} />
              </button>
            </div>
            {/* Share results ("Link copied") announced, not just titled */}
            <span className="visually-hidden" role="status">
              {shareFeedback}
            </span>
          </header>

          {showTabOverview && (
            <div
              ref={overviewRef}
              id="tab-overview"
              className="tab-overview"
              role="dialog"
              aria-label={t.openTabs}
              onBlur={(e) => {
                // Non-modal, but focus tabbing away closes it instead of
                // leaving it floating over wherever focus went
                const next = e.relatedTarget;
                if (
                  next &&
                  !e.currentTarget.contains(next) &&
                  !overviewButtonRef.current?.contains(next)
                ) {
                  setShowTabOverview(false);
                }
              }}
            >
              <div className="sidebar-label">{t.tabs}</div>
              {tabs.map((tab) => (
                <div key={tab.id} className="tab-overview-row">
                  <button
                    type="button"
                    className={`tab-overview-item ${tab.id === activeId ? "active" : ""}`}
                    aria-current={tab.id === activeId ? "true" : undefined}
                    onClick={() => {
                      setActiveId(tab.id);
                      setShowTabOverview(false);
                      overviewButtonRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    <span className="tab-icon">
                      <Icon name={tab.icon} size={14} />
                    </span>
                    <span className="tab-overview-text">
                      <span className="tab-title">{tab.title}</span>
                      <span className="tab-overview-url">{tab.url}</span>
                    </span>
                  </button>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      aria-label={t.closeTab(tab.title)}
                      className="tab-overview-close"
                      onClick={(e) => {
                        closeTab(e, tab.id, { focusTab: false });
                        overviewButtonRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Horizontal Full-Width Pill Tab Bar. Both strips stay mounted
              inside slots whose height/width animate, so switching sides
              pushes the body instead of teleporting it; the hidden strip
              is inert and visibility:hidden, out of tab order and the
              accessibility tree */}
          <div className="tab-strip-slot" inert={prefs.tabLayout !== "horizontal"}>
            <nav
              className="tab-strip"
              role="tablist"
              aria-label={t.openTabs}
              aria-orientation="horizontal"
            >
              {tabs.map(renderTab("top"))}
            </nav>
            {/* The shell is a preview: say so where it cannot be missed,
                like the embedded preview banner does */}
            <p className="preview-note shell-preview-note" role="status">
              {t.previewOnly}
            </p>
          </div>
        </div>

        {/* Main Body */}
        <div className="browser-body">
          <div className="sidebar-slot" inert={prefs.tabLayout !== "vertical"}>
            <aside className="sidebar" aria-label={t.sidebarTabs}>
              <div className="sidebar-label">{t.tabs}</div>
              <div
                className="sidebar-tabs"
                role="tablist"
                aria-label={t.sidebarTabs}
                aria-orientation="vertical"
              >
                {tabs.map(renderTab("side"))}
                <button
                  type="button"
                  className="sidebar-new-tab"
                  title={t.newTab}
                  aria-label={t.newTab}
                  onClick={addNewTab}
                >
                  <Icon name="plus" size={14} />
                  <span className="sidebar-new-tab-label">{t.newTab}</span>
                </button>
              </div>
            </aside>
          </div>

          <main
            className="viewport"
            id="tab-panel"
            role="tabpanel"
            aria-labelledby={`${prefs.tabLayout === "vertical" ? "side" : "top"}-tab-${activeId}`}
          >
            {isStartPage ? (
              <StartPage
                trackersBlocked={PREVIEW_TRACKERS_BLOCKED}
                privacyStats={PREVIEW_PRIVACY_STATS}
                containers={containers}
                currentUserContextId={activeTab.userContextId ?? 0}
                trackerDomains={trackerDomains}
                onToggleTrackerDomain={(domain, allowed) =>
                  setTrackerDomains((prev) =>
                    prev.map((entry) =>
                      entry.domain === domain
                        ? {
                            ...entry,
                            allowed,
                            action: allowed
                              ? "allow"
                              : entry.cookieBlockOnly
                                ? "cookieblock"
                                : "block",
                          }
                        : entry,
                    ),
                  )
                }
                onOpen={openOrFocus}
                onOpenPrivacyReport={openPrivacyReport}
                onOpenContainer={openContainer}
                onOpenContainerSettings={openContainerSettings}
              />
            ) : (
              <section className="page-placeholder">
                <div className="glass-card" style={{ cursor: "default" }}>
                  <div className="card-top">
                    <span className="card-top-left">
                      <Icon name={activeTab.icon} size={14} />
                      {activeTab.url}
                    </span>
                  </div>
                  <div className="card-value">{activeTab.title}</div>
                  <div className="card-meta">{t.geckoNote}</div>
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="subtle-pill"
                      onClick={() =>
                        navigateActive({ url: "about:newtab", title: "Sherry", icon: "compass" })
                      }
                    >
                      {t.backToStart}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </main>
        </div>

        <CustomizeStartPage
          open={showCustomize}
          preview
          onToggle={() => {
            // Never both popovers at once, including via keyboard, where
            // no outside press closes the overview first
            setShowTabOverview(false);
            setShowCustomize((v) => !v);
          }}
          prefs={prefs}
          onChange={updatePref}
        />
      </div>
    </div>
  );
}
