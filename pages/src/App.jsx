import { useEffect, useState } from "react";
import {
  applySherryPrefs,
  attachFocusModalityTracker,
} from "@chrome/scripts/sherry-prefs.mjs";

const INITIAL_TABS = [
  { id: "start", title: "Start Page", url: "about:newtab", icon: "compass" },
  { id: "dev", title: "Apple Developer", url: "developer.apple.com", icon: "code" },
  { id: "verge", title: "The Verge", url: "theverge.com", icon: "article" },
];

const FAVORITES = [
  { name: "Apple Developer", url: "developer.apple.com", icon: "code" },
  { name: "Wikipedia", url: "wikipedia.org", icon: "book" },
  { name: "The Verge", url: "theverge.com", icon: "article" },
  { name: "Unsplash", url: "unsplash.com", icon: "image" },
  { name: "Are.na", url: "are.na", icon: "grid" },
];

function Icon({ name, size = 16 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.8",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  switch (name) {
    case "sidebar":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M9 4v16" />
        </svg>
      );
    case "back":
      return (
        <svg {...common}>
          <path d="m15 18-6-6 6-6" />
        </svg>
      );
    case "forward":
      return (
        <svg {...common}>
          <path d="m9 18 6-6-6-6" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "mic":
      return (
        <svg {...common}>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 17v4" />
        </svg>
      );
    case "share":
      return (
        <svg {...common}>
          <path d="M12 3v12M8 7l4-4 4 4" />
          <path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "tabs":
      return (
        <svg {...common}>
          <rect x="7" y="7" width="13" height="13" rx="2.5" />
          <path d="M15 7V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H7" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
    case "compass":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" />
        </svg>
      );
    case "code":
      return (
        <svg {...common}>
          <path d="m8 9-4 3 4 3M16 9l4 3-4 3M13.5 6l-3 12" />
        </svg>
      );
    case "book":
      return (
        <svg {...common}>
          <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H12v18H4.5A2.5 2.5 0 0 1 2 18.5Z" />
          <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H12v18h7.5a2.5 2.5 0 0 0 2.5-2.5Z" />
        </svg>
      );
    case "article":
      return (
        <svg {...common}>
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8 8h8M8 12h8M8 16h5" />
        </svg>
      );
    case "image":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <circle cx="9" cy="10" r="1.5" />
          <path d="m21 16-5-5-6 6-2-2-5 5" />
        </svg>
      );
    case "grid":
      return (
        <svg {...common}>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Z" />
          <path d="m9.5 12 1.8 1.8 3.4-3.6" />
        </svg>
      );
    case "glasses":
      return (
        <svg {...common}>
          <circle cx="7" cy="14" r="3" />
          <circle cx="17" cy="14" r="3" />
          <path d="M10 14h4M4 13l1.8-5M20 13l-1.8-5" />
        </svg>
      );
    case "sliders":
      return (
        <svg {...common}>
          <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
          <circle cx="15" cy="7" r="2" />
          <circle cx="9" cy="12" r="2" />
          <circle cx="17" cy="17" r="2" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...common}>
          <path d="m9 6 6 6-6 6" />
        </svg>
      );
    default:
      return null;
  }
}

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

  const openOrFocus = (url, title, icon = "article") => {
    const existing = tabs.find((t) => t.url === url);
    if (existing) {
      setActiveId(existing.id);
      return;
    }
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setTabs((prev) => [...prev, { id, title, url, icon }]);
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
        {/* Subtle monochrome wave backdrop */}
        <svg
          className="window-backdrop"
          viewBox="0 0 1200 760"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 590 C 320 560, 560 390, 940 240 C 1070 190, 1140 140, 1200 100 L 1200 220 C 1040 310, 880 390, 620 520 C 380 640, 160 660, 0 680 Z"
            fill="var(--mono-wave-1)"
          />
          <path
            d="M0 640 C 360 610, 640 440, 1200 160 L 1200 760 L 0 760 Z"
            fill="var(--mono-wave-2)"
          />
        </svg>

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
              <section className="start-page">
                <div className="start-hero">
                  <h1 className="start-title">Start Page</h1>
                  <p className="start-subtitle">
                    Search the web or pick up where you left off.
                  </p>
                </div>

                <div>
                  <div className="favorites-header">
                    <span className="favorites-title">Favorites</span>
                    <button
                      type="button"
                      className="subtle-pill"
                      onClick={() => setShowCustomize(true)}
                    >
                      Edit
                    </button>
                  </div>

                  <div className="favorites-grid">
                    {FAVORITES.map((fav) => (
                      <button
                        key={fav.url}
                        type="button"
                        className="fav-item"
                        onClick={() => openOrFocus(fav.url, fav.name, fav.icon)}
                      >
                        <span className="fav-tile">
                          <Icon name={fav.icon} size={24} />
                        </span>
                        <span className="fav-label">{fav.name}</span>
                      </button>
                    ))}
                    <button type="button" className="fav-item" onClick={addNewTab}>
                      <span className="fav-tile add">
                        <Icon name="plus" size={24} />
                      </span>
                      <span className="fav-label">Add Favorite</span>
                    </button>
                  </div>
                </div>

                <div className="summary-grid">
                  <button
                    type="button"
                    className="glass-card"
                    onClick={() => openOrFocus("about:protections", "Privacy Report", "shield")}
                  >
                    <div className="card-top">
                      <span className="card-top-left">
                        <Icon name="shield" size={14} />
                        Privacy Report
                      </span>
                      <Icon name="chevron" size={14} />
                    </div>
                    <div className="card-value">24 trackers prevented</div>
                    <div className="card-meta">In the last 7 days</div>
                  </button>

                  <button
                    type="button"
                    className="glass-card"
                    onClick={() =>
                      openOrFocus("developer.apple.com", "Designing for the web", "glasses")
                    }
                  >
                    <div className="card-top">
                      <span className="card-top-left">
                        <Icon name="glasses" size={14} />
                        Reading List
                      </span>
                      <Icon name="chevron" size={14} />
                    </div>
                    <div className="card-value">Designing for the web</div>
                    <div className="card-meta">developer.apple.com</div>
                  </button>
                </div>
              </section>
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
                      onClick={() => openOrFocus("about:newtab", "Start Page", "compass")}
                    >
                      Back to Start Page
                    </button>
                  </div>
                </div>
              </section>
            )}
          </main>
        </div>

        {/* Customize Start Page Popover */}
        {showCustomize && (
          <div className="customize-popover" role="dialog" aria-label="Customize Start Page">
            <h2 className="popover-title">Customize Start Page</h2>

            <div className="popover-row">
              <span>Appearance</span>
              <div className="segmented">
                {[
                  ["dark", "Dark"],
                  ["light", "White"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`seg-btn ${prefs.theme === value ? "active" : ""}`}
                    onClick={() => updatePref("theme", value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="popover-row">
              <span>Tab Layout</span>
              <div className="segmented">
                {[
                  ["horizontal", "Top"],
                  ["vertical", "Side"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`seg-btn ${prefs.tabLayout === value ? "active" : ""}`}
                    onClick={() => updatePref("tabLayout", value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="popover-row">
              <span>Glass Blur</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.blurEnabled}
                className={`mono-toggle ${prefs.blurEnabled ? "on" : ""}`}
                onClick={() => updatePref("blurEnabled", !prefs.blurEnabled)}
              >
                <span className="mono-toggle-thumb" />
              </button>
            </div>
          </div>
        )}

        {/* Floating Bottom-Right Customize Start Page Pill */}
        <button
          type="button"
          className="customize-fab"
          onClick={() => setShowCustomize((v) => !v)}
        >
          <Icon name="sliders" size={14} />
          Customize Start Page
        </button>
      </div>
    </div>
  );
}
