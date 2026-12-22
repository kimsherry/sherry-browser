import Icon from "./Icon.jsx";

const FAVORITES = [
  { name: "Apple Developer", url: "developer.apple.com", icon: "code" },
  { name: "Wikipedia", url: "wikipedia.org", icon: "book" },
  { name: "The Verge", url: "theverge.com", icon: "article" },
  { name: "Unsplash", url: "unsplash.com", icon: "image" },
  { name: "Are.na", url: "are.na", icon: "grid" },
];

const READING_LIST_ITEM = {
  name: "Designing for the web",
  url: "developer.apple.com",
  icon: "glasses",
};

// A real link, unless the browser shell preview handles the navigation itself
function SiteLink({ site, onOpen, ...props }) {
  if (onOpen) return <button type="button" onClick={() => onOpen(site)} {...props} />;
  return <a href={`https://${site.url}`} {...props} />;
}

/* Subtle monochrome wave backdrop */
export function Backdrop() {
  return (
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
  );
}

export function StartPage({
  trackersBlocked,
  onOpen,
  onOpenPrivacyReport,
  onAddFavorite,
  onCustomize,
}) {
  return (
    <section className="start-page">
      <div className="start-hero">
        <h1 className="start-title">Start Page</h1>
        <p className="start-subtitle">Search the web or pick up where you left off.</p>
      </div>

      <div>
        <div className="favorites-header">
          <span className="favorites-title">Favorites</span>
          <button type="button" className="subtle-pill" onClick={onCustomize}>
            Edit
          </button>
        </div>

        <div className="favorites-grid">
          {FAVORITES.map((fav) => (
            <SiteLink key={fav.url} site={fav} onOpen={onOpen} className="fav-item">
              <span className="fav-tile">
                <Icon name={fav.icon} size={24} />
              </span>
              <span className="fav-label">{fav.name}</span>
            </SiteLink>
          ))}
          {onAddFavorite && (
            <button type="button" className="fav-item" onClick={onAddFavorite}>
              <span className="fav-tile add">
                <Icon name="plus" size={24} />
              </span>
              <span className="fav-label">Add Favorite</span>
            </button>
          )}
        </div>
      </div>

      <div className="summary-grid">
        <button type="button" className="glass-card" onClick={onOpenPrivacyReport}>
          <div className="card-top">
            <span className="card-top-left">
              <Icon name="shield" size={14} />
              Privacy Report
            </span>
            <Icon name="chevron" size={14} />
          </div>
          <div className="card-value">
            {trackersBlocked.toLocaleString()} {trackersBlocked === 1 ? "tracker" : "trackers"}{" "}
            prevented
          </div>
          <div className="card-meta">In the last 7 days</div>
        </button>

        <SiteLink site={READING_LIST_ITEM} onOpen={onOpen} className="glass-card">
          <div className="card-top">
            <span className="card-top-left">
              <Icon name="glasses" size={14} />
              Reading List
            </span>
            <Icon name="chevron" size={14} />
          </div>
          <div className="card-value">{READING_LIST_ITEM.name}</div>
          <div className="card-meta">{READING_LIST_ITEM.url}</div>
        </SiteLink>
      </div>
    </section>
  );
}

function Segmented({ options, value, onChange }) {
  return (
    <div className="segmented">
      {options.map(([option, label]) => (
        <button
          key={option}
          type="button"
          className={`seg-btn ${value === option ? "active" : ""}`}
          onClick={() => onChange(option)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* Floating bottom-right pill and its popover */
export function CustomizeStartPage({ open, onToggle, prefs, onChange }) {
  return (
    <>
      {open && (
        <div className="customize-popover" role="dialog" aria-label="Customize Start Page">
          <h2 className="popover-title">Customize Start Page</h2>

          <div className="popover-row">
            <span>Appearance</span>
            <Segmented
              options={[
                ["dark", "Dark"],
                ["light", "White"],
              ]}
              value={prefs.theme}
              onChange={(value) => onChange("theme", value)}
            />
          </div>

          <div className="popover-row">
            <span>Tab Layout</span>
            <Segmented
              options={[
                ["horizontal", "Top"],
                ["vertical", "Side"],
              ]}
              value={prefs.tabLayout}
              onChange={(value) => onChange("tabLayout", value)}
            />
          </div>

          <div className="popover-row">
            <span>Glass Blur</span>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.blurEnabled}
              aria-label="Glass Blur"
              className={`mono-toggle ${prefs.blurEnabled ? "on" : ""}`}
              onClick={() => onChange("blurEnabled", !prefs.blurEnabled)}
            >
              <span className="mono-toggle-thumb" />
            </button>
          </div>
        </div>
      )}

      <button type="button" className="customize-fab" aria-expanded={open} onClick={onToggle}>
        <Icon name="sliders" size={14} />
        Customize Start Page
      </button>
    </>
  );
}
