import { useCallback, useEffect, useState } from "react";
import {
  SHERRY_DEFAULT_PREFS,
  applySherryPrefs,
  attachFocusModalityTracker,
} from "@chrome/scripts/sherry-prefs.mjs";
import Icon from "./Icon.jsx";
import { Backdrop, CustomizeStartPage, StartPage } from "./StartPage.jsx";
import { lang, t } from "./strings.js";

const INITIAL_TABS = [
  { id: "start", title: "Sherry", url: "about:newtab", icon: "compass" },
  { id: "dev", title: "Apple Developer", url: "developer.apple.com", icon: "code" },
  { id: "verge", title: "The Verge", url: "theverge.com", icon: "article" },
];

export default function App() {
  const [prefs, setPrefs] = useState({
    ...SHERRY_DEFAULT_PREFS,
    tabLayout: "horizontal", // "horizontal" | "vertical"
  });
  const [tabs, setTabs] = useState(INITIAL_TABS);
  const [activeId, setActiveId] = useState("start");
  const [urlInput, setUrlInput] = useState("");
  const [showCustomize, setShowCustomize] = useState(false);
  const [privacyStats] = useState({ blockedRequests: 18, trackers: 6, cdnServed: 12 });
  const [containers] = useState([
    { userContextId: 1, name: lang === "ko" ? "개인" : "Personal", color: "blue" },
    { userContextId: 2, name: lang === "ko" ? "업무" : "Work", color: "turquoise" },
    { userContextId: 3, name: lang === "ko" ? "금융" : "Banking", color: "green" },
  ]);

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const isStartPage = activeTab.url === "about:newtab";

  useEffect(() => {
    applySherryPrefs(document.documentElement, prefs);
  }, [prefs]);

  useEffect(() => {
    return attachFocusModalityTracker(window);
  }, []);

  useEffect(() => {
    setUrlInput(isStartPage ? "" : activeTab.url);
  }, [activeTab.url, isStartPage]);

  const updatePref = (key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
  };

  // Stable between tab changes, so the memoized StartPage can skip pref updates
  const openOrFocus = useCallback(
    ({ url, name, icon }) => {
      const existing = tabs.find((tab) => tab.url === url);
      if (existing) {
        setActiveId(existing.id);
        return;
      }
      const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      setTabs((prev) => [...prev, { id, title: name, url, icon }]);
      setActiveId(id);
    },
    [tabs],
  );

  const openPrivacyReport = useCallback(
    () => openOrFocus({ url: "about:protections", name: t.privacyReport, icon: "shield" }),
    [openOrFocus],
  );

  const openContainer = useCallback((userContextId) => {
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const container = containers.find((item) => item.userContextId === userContextId);
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: container ? container.name : t.defaultContainer,
        url: "about:newtab",
        icon: "compass",
      },
    ]);
    setActiveId(id);
  }, [containers]);

  const openContainerSettings = useCallback(
    () => openOrFocus({ url: "about:preferences#containers", name: t.containers, icon: "grid" }),
    [openOrFocus],
  );

  const addNewTab = () => {
    const id = `tab-${Date.now()}`;
    setTabs((prev) => [...prev, { id, title: "Sherry", url: "about:newtab", icon: "compass" }]);
    setActiveId(id);
  };

  const closeTab = (event, id) => {
    event.stopPropagation();
    if (tabs.length === 1) return;
    const next = tabs.filter((tab) => tab.id !== id);
    setTabs(next);
    if (activeId === id) {
      setActiveId(next[next.length - 1].id);
    }
  };

  const renderTab = (tab) => (
    <div
      key={tab.id}
      role="tab"
      aria-selected={tab.id === activeId}
      tabIndex={0}
      className={`tab-item ${tab.id === activeId ? "active" : ""}`}
      onClick={() => setActiveId(tab.id)}
      onKeyDown={(e) => e.key === "Enter" && setActiveId(tab.id)}
    >
      <span className="tab-icon">
        <Icon name={tab.icon} size={14} />
      </span>
      <span className="tab-title">{tab.title}</span>
      {tabs.length > 1 && (
        <span
          role="button"
          aria-label={t.closeTab(tab.title)}
          className="tab-close"
          onClick={(e) => closeTab(e, tab.id)}
        >
          <Icon name="close" size={12} />
        </span>
      )}
    </div>
  );

  return (
    <div className="stage">
      <div className="browser-window">
        <Backdrop />

        {/* Top Chrome Layer */}
        <div className="chrome-layer">
          <header className="topbar">
            <div className="pill-cluster">
              <button
                type="button"
                className={`pill-btn ${prefs.tabLayout === "vertical" ? "active" : ""}`}
                title={t.toggleSidebar}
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
              <button type="button" className="pill-btn" title={t.back}>
                <Icon name="back" size={16} />
              </button>
              <button type="button" className="pill-btn" title={t.forward}>
                <Icon name="forward" size={16} />
              </button>
            </div>

            <form
              className="urlbar"
              onSubmit={(e) => {
                e.preventDefault();
                const value = urlInput.trim();
                if (!value) return;
                setTabs((prev) =>
                  prev.map((tab) =>
                    tab.id === activeId
                      ? {
                          ...tab,
                          url: value,
                          title: value.replace(/^https?:\/\//, ""),
                          icon: "article",
                        }
                      : tab,
                  ),
                );
              }}
            >
              <span className="urlbar-icon">
                <Icon name="search" size={15} />
              </span>
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t.search}
                aria-label={t.search}
              />
              <span className="urlbar-icon">
                <Icon name="mic" size={15} />
              </span>
            </form>

            <div className="pill-cluster">
              <button type="button" className="pill-btn" title={t.share}>
                <Icon name="share" size={15} />
              </button>
              <button type="button" className="pill-btn" title={t.newTab} onClick={addNewTab}>
                <Icon name="plus" size={16} />
              </button>
              <button
                type="button"
                className={`pill-btn ${showCustomize ? "active" : ""}`}
                title={t.tabOverview}
                onClick={() => setShowCustomize((v) => !v)}
              >
                <Icon name="tabs" size={15} />
              </button>
            </div>
          </header>

          {/* Horizontal Full-Width Pill Tab Bar */}
          {prefs.tabLayout === "horizontal" && (
            <nav className="tab-strip" role="tablist" aria-label={t.openTabs}>
              {tabs.map(renderTab)}
            </nav>
          )}
        </div>

        {/* Main Body */}
        <div className="browser-body">
          {prefs.tabLayout === "vertical" && (
            <aside className="sidebar" aria-label={t.sidebarTabs}>
              <div className="sidebar-label">{t.tabs}</div>
              <div className="sidebar-tabs" role="tablist">
                {tabs.map(renderTab)}
                <button type="button" className="sidebar-new-tab" onClick={addNewTab}>
                  <Icon name="plus" size={14} />
                  {t.newTab}
                </button>
              </div>
            </aside>
          )}

          <main className="viewport">
            {isStartPage ? (
              <StartPage
                trackersBlocked={24}
                privacyStats={privacyStats}
                containers={containers}
                currentUserContextId={0}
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
                        openOrFocus({ url: "about:newtab", name: "Sherry", icon: "compass" })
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
          onToggle={() => setShowCustomize((v) => !v)}
          prefs={prefs}
          onChange={updatePref}
        />
      </div>
    </div>
  );
}
