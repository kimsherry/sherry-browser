import { useEffect, useState } from "react";
import {
  applySherryPrefs,
  attachFocusModalityTracker,
} from "@chrome/scripts/sherry-prefs.mjs";
import Icon from "./Icon.jsx";
import { Backdrop, CustomizeStartPage, StartPage } from "./StartPage.jsx";

const INITIAL_TABS = [
  { id: "start", title: "Start Page", url: "about:newtab", icon: "compass" },
  { id: "dev", title: "Apple Developer", url: "developer.apple.com", icon: "code" },
  { id: "verge", title: "The Verge", url: "theverge.com", icon: "article" },
];

export default function App() {
  const [prefs, setPrefs] = useState({
    theme: "dark", // "dark" | "light"
    tabLayout: "horizontal", // "horizontal" | "vertical"
    blurEnabled: true,
  });
  const [tabs, setTabs] = useState(INITIAL_TABS);
  const [activeId, setActiveId] = useState("start");
  const [urlInput, setUrlInput] = useState("");
  const [showCustomize, setShowCustomize] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0];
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

  const openOrFocus = ({ url, name, icon }) => {
    const existing = tabs.find((t) => t.url === url);
    if (existing) {
      setActiveId(existing.id);
      return;
    }
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setTabs((prev) => [...prev, { id, title: name, url, icon }]);
    setActiveId(id);
  };

  const addNewTab = () => {
    const id = `tab-${Date.now()}`;
    setTabs((prev) => [...prev, { id, title: "Start Page", url: "about:newtab", icon: "compass" }]);
    setActiveId(id);
  };

  const closeTab = (event, id) => {
    event.stopPropagation();
    if (tabs.length === 1) return;
    const next = tabs.filter((t) => t.id !== id);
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
          aria-label={`Close ${tab.title}`}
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
                title="Toggle sidebar tabs"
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
              <button type="button" className="pill-btn" title="Back">
                <Icon name="back" size={16} />
              </button>
              <button type="button" className="pill-btn" title="Forward">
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
                  prev.map((t) =>
                    t.id === activeId
                      ? {
                          ...t,
                          url: value,
                          title: value.replace(/^https?:\/\//, ""),
                          icon: "article",
                        }
                      : t,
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
                placeholder="Search or enter website name"
                aria-label="Search or enter website name"
              />
              <span className="urlbar-icon">
                <Icon name="mic" size={15} />
              </span>
            </form>

            <div className="pill-cluster">
              <button type="button" className="pill-btn" title="Share">
                <Icon name="share" size={15} />
              </button>
              <button type="button" className="pill-btn" title="New tab" onClick={addNewTab}>
                <Icon name="plus" size={16} />
              </button>
              <button
                type="button"
                className={`pill-btn ${showCustomize ? "active" : ""}`}
                title="Tab overview / Customize"
                onClick={() => setShowCustomize((v) => !v)}
              >
                <Icon name="tabs" size={15} />
              </button>
            </div>
          </header>

          {/* Horizontal Full-Width Pill Tab Bar */}
          {prefs.tabLayout === "horizontal" && (
            <nav className="tab-strip" role="tablist" aria-label="Open tabs">
              {tabs.map(renderTab)}
            </nav>
          )}
        </div>

        {/* Main Body */}
        <div className="browser-body">
          {prefs.tabLayout === "vertical" && (
            <aside className="sidebar" aria-label="Sidebar tabs">
              <div className="sidebar-label">TABS</div>
              <div className="sidebar-tabs" role="tablist">
                {tabs.map(renderTab)}
                <button type="button" className="sidebar-new-tab" onClick={addNewTab}>
                  <Icon name="plus" size={14} />
                  New Tab
                </button>
              </div>
            </aside>
          )}

          <main className="viewport">
            {isStartPage ? (
              <StartPage
                trackersBlocked={24}
                onOpen={openOrFocus}
                onOpenPrivacyReport={() =>
                  openOrFocus({ url: "about:protections", name: "Privacy Report", icon: "shield" })
                }
                onAddFavorite={addNewTab}
                onCustomize={() => setShowCustomize(true)}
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
                  <div className="card-meta">
                    실제 Sherry Browser 빌드 시 이 영역을 Gecko 엔진이 렌더링합니다.
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="subtle-pill"
                      onClick={() =>
                        openOrFocus({ url: "about:newtab", name: "Start Page", icon: "compass" })
                      }
                    >
                      Back to Start Page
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
