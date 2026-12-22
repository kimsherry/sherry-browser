import { useEffect, useRef, useState } from "react";
import {
  defaultName,
  loadFavorites,
  normalizeUrl,
  saveFavorites,
  toHref,
  watchFavorites,
} from "./favorites.js";
import Icon from "./Icon.jsx";

const READING_LIST_ITEM = {
  name: "Designing for the web",
  url: "developer.apple.com",
  icon: "glasses",
};

// A real link, unless the browser shell preview handles the navigation itself
function SiteLink({ site, onOpen, ...props }) {
  if (onOpen) return <button type="button" onClick={() => onOpen(site)} {...props} />;
  return <a href={toHref(site.url)} {...props} />;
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

/* Glass modal to add a favorite, or to edit the one passed in */
function FavoriteDialog({ favorite, favorites, onSave, onClose }) {
  const dialogRef = useRef(null);
  const [name, setName] = useState(favorite?.name ?? "");
  const [url, setUrl] = useState(favorite?.url ?? "");
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const submit = (event) => {
    event.preventDefault();
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError("Enter a web address, like example.com");
      return;
    }
    if (favorites.some((fav) => fav.url !== favorite?.url && fav.url === normalized)) {
      setError("This address is already in Favorites");
      return;
    }
    onSave({
      name: name.trim() || defaultName(normalized),
      url: normalized,
      // The icon belongs to the site, not to the name
      icon: favorite?.url === normalized ? favorite.icon : undefined,
    });
  };

  return (
    <dialog
      ref={dialogRef}
      className="favorite-dialog"
      aria-labelledby="favorite-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Only the backdrop reports the dialog itself: the form covers the rest
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form className="favorite-form" noValidate onSubmit={submit}>
        <h2 id="favorite-dialog-title" className="popover-title">
          {favorite ? "Edit Favorite" : "Add Favorite"}
        </h2>
        <label className="favorite-field">
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Optional"
            maxLength={60}
            autoComplete="off"
          />
        </label>
        <label className="favorite-field">
          URL
          <input
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setError("");
            }}
            placeholder="example.com"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={Boolean(error)}
            aria-describedby="favorite-error"
          />
        </label>
        <p id="favorite-error" className="favorite-error" role="alert">
          {error}
        </p>
        <div className="favorite-actions">
          <button type="button" className="subtle-pill" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="subtle-pill primary">
            {favorite ? "Save" : "Add"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function FavoriteTile({ favorite }) {
  return (
    <>
      <span className="fav-tile">
        {favorite.icon ? (
          <Icon name={favorite.icon} size={24} />
        ) : (
          <span className="fav-letter" aria-hidden="true">
            {Array.from(favorite.name)[0].toUpperCase()}
          </span>
        )}
      </span>
      <span className="fav-label">{favorite.name}</span>
    </>
  );
}

function Favorites({ onOpen }) {
  const [favorites, setFavorites] = useState(loadFavorites);
  const [editing, setEditing] = useState(false);
  // null when closed, {} to add, { favorite } to edit
  const [dialog, setDialog] = useState(null);

  useEffect(() => watchFavorites(setFavorites), []);

  const update = (next) => setFavorites(saveFavorites(next));

  const save = (saved) => {
    const index = favorites.findIndex((fav) => fav.url === dialog.favorite?.url);
    update(index === -1 ? [...favorites, saved] : favorites.with(index, saved));
    setDialog(null);
  };

  return (
    <div>
      <div className="favorites-header">
        <span className="favorites-title">Favorites</span>
        <button type="button" className="subtle-pill" onClick={() => setEditing((v) => !v)}>
          {editing ? "Done" : "Edit"}
        </button>
      </div>

      <div className="favorites-grid">
        {favorites.map((fav) =>
          editing ? (
            <div key={fav.url} className="fav-cell">
              <button
                type="button"
                className="fav-item"
                aria-label={`Edit ${fav.name}`}
                onClick={() => setDialog({ favorite: fav })}
              >
                <FavoriteTile favorite={fav} />
              </button>
              <button
                type="button"
                className="fav-remove"
                aria-label={`Remove ${fav.name}`}
                onClick={() => update(favorites.filter((other) => other !== fav))}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          ) : (
            <SiteLink key={fav.url} site={fav} onOpen={onOpen} className="fav-item">
              <FavoriteTile favorite={fav} />
            </SiteLink>
          ),
        )}
        <button type="button" className="fav-item" onClick={() => setDialog({})}>
          <span className="fav-tile add">
            <Icon name="plus" size={24} />
          </span>
          <span className="fav-label">Add Favorite</span>
        </button>
      </div>

      {dialog && (
        <FavoriteDialog
          favorite={dialog.favorite}
          favorites={favorites}
          onSave={save}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

export function StartPage({ trackersBlocked, onOpen, onOpenPrivacyReport }) {
  return (
    <section className="start-page">
      <div className="start-hero">
        <h1 className="start-title">Start Page</h1>
        <p className="start-subtitle">Search the web or pick up where you left off.</p>
      </div>

      <Favorites onOpen={onOpen} />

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
