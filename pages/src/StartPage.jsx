import { memo, useEffect, useRef, useState } from "react";
import { BLUR_INTENSITY_RANGE, BLUR_OPACITY_RANGE } from "@chrome/scripts/sherry-prefs.mjs";
import {
  defaultName,
  loadFavorites,
  normalizeUrl,
  saveFavorites,
  toHref,
  watchFavorites,
} from "./favorites.js";
import Icon from "./Icon.jsx";
import { t } from "./strings.js";

// A real link, unless the browser shell preview handles the navigation itself
function SiteLink({ site, onOpen, ...props }) {
  if (onOpen) return <button type="button" onClick={() => onOpen(site)} {...props} />;
  return <a href={toHref(site.url)} {...props} />;
}

/* Subtle monochrome wave backdrop */
export const Backdrop = memo(function Backdrop() {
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
});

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
      setError(t.invalidUrl);
      return;
    }
    if (favorites.some((fav) => fav.url !== favorite?.url && fav.url === normalized)) {
      setError(t.duplicateUrl);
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
          {favorite ? t.editFavorite : t.addFavorite}
        </h2>
        <label className="favorite-field">
          {t.name}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t.optional}
            maxLength={60}
            autoComplete="off"
          />
        </label>
        <label className="favorite-field">
          {t.url}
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
            {t.cancel}
          </button>
          <button type="submit" className="subtle-pill primary">
            {favorite ? t.save : t.add}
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
        <span className="favorites-title">{t.favorites}</span>
        <button type="button" className="subtle-pill" onClick={() => setEditing((v) => !v)}>
          {editing ? t.done : t.edit}
        </button>
      </div>

      <div className="favorites-grid">
        {favorites.map((fav) =>
          editing ? (
            <div key={fav.url} className="fav-cell">
              <button
                type="button"
                className="fav-item"
                aria-label={t.editItem(fav.name)}
                onClick={() => setDialog({ favorite: fav })}
              >
                <FavoriteTile favorite={fav} />
              </button>
              <button
                type="button"
                className="fav-remove"
                aria-label={t.removeItem(fav.name)}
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
          <span className="fav-label">{t.addFavorite}</span>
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

function Containers({ containers, currentUserContextId, onOpen, onManage }) {
  return (
    <div className="containers-section">
      <div className="favorites-header">
        <span className="favorites-title">{t.containers}</span>
        {onManage && (
          <button type="button" className="subtle-pill" onClick={onManage}>
            {t.manageContainers}
          </button>
        )}
      </div>
      <p className="containers-note">{t.containersNote}</p>
      <div className="containers-row">
        <button
          type="button"
          className={`container-chip ${currentUserContextId === 0 ? "active" : ""}`}
          onClick={() => onOpen(0)}
        >
          <span className="container-dot" />
          {t.defaultContainer}
        </button>
        {containers.map((container) => (
          <button
            key={container.userContextId}
            type="button"
            className={`container-chip ${
              currentUserContextId === container.userContextId ? "active" : ""
            }`}
            onClick={() => onOpen(container.userContextId)}
          >
            <span className="container-dot" data-color={container.color} />
            {container.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export const StartPage = memo(function StartPage({
  trackersBlocked,
  privacyStats,
  containers = [],
  currentUserContextId = 0,
  update,
  onOpen,
  onOpenPrivacyReport,
  onOpenContainer,
  onOpenContainerSettings,
}) {
  return (
    <section className="start-page">
      <div className="start-hero">
        <h1 className="start-title">Sherry Browser</h1>
        <p className="start-subtitle">{t.subtitle}</p>
        {update && (
          <a className="subtle-pill update-pill" href={update.url} rel="noreferrer">
            {t.updateAvailable(update.version)}
          </a>
        )}
      </div>

      <Favorites onOpen={onOpen} />

      {onOpenContainer && (
        <Containers
          containers={containers}
          currentUserContextId={currentUserContextId}
          onOpen={onOpenContainer}
          onManage={onOpenContainerSettings}
        />
      )}

      <div className="summary-grid">
        <button type="button" className="glass-card" onClick={onOpenPrivacyReport}>
          <div className="card-top">
            <span className="card-top-left">
              <Icon name="shield" size={14} />
              {t.privacyReport}
            </span>
            <Icon name="chevron" size={14} />
          </div>
          <div className="card-value">{t.trackersPrevented(trackersBlocked)}</div>
          <div className="card-meta">{t.last7Days}</div>
        </button>

        <div className="glass-card static">
          <div className="card-top">
            <span className="card-top-left">
              <Icon name="shield" size={14} />
              {t.learnedTrackers}
            </span>
          </div>
          <div className="card-value">
            {t.trackersBlockedCount(privacyStats?.blockedRequests ?? 0)}
          </div>
          <div className="card-meta">{t.learnedDomains(privacyStats?.trackers ?? 0)}</div>
        </div>

        <div className="glass-card static">
          <div className="card-top">
            <span className="card-top-left">
              <Icon name="grid" size={14} />
              {t.localCdn}
            </span>
          </div>
          <div className="card-value">{t.cdnServedCount(privacyStats?.cdnServed ?? 0)}</div>
          <div className="card-meta">{t.localCdnNote}</div>
        </div>
      </div>
    </section>
  );
});

function Segmented({ options, value, onChange }) {
  return (
    <div className="segmented">
      {options.map(([option, label]) => (
        <button
          key={option}
          type="button"
          className={`seg-btn ${value === option ? "active" : ""}`}
          aria-pressed={value === option}
          onClick={() => onChange(option)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, describedBy, checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      className={`mono-toggle ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="mono-toggle-thumb" />
    </button>
  );
}

function Slider({ label, unit, range: { min, max }, value, disabled, onChange }) {
  return (
    <label className={`popover-field ${disabled ? "disabled" : ""}`}>
      <span className="popover-row">
        {label}
        <span className="popover-value">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        className="mono-range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${value}${unit}`}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` }}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

function UpdateStatus({ check }) {
  switch (check?.status) {
    case "latest":
      return t.updateLatest(check.version);
    case "available":
      return (
        <a className="subtle-pill update-pill compact" href={check.url} rel="noreferrer">
          {t.updateFound(check.version)}
        </a>
      );
    case "tor":
      return t.updateSkippedTor;
    case "error":
      return t.updateError;
    default:
      return null;
  }
}

/* Floating bottom-right pill and its popover. The shell preview has no onCheckUpdate */
export function CustomizeStartPage({
  open,
  onToggle,
  prefs,
  onChange,
  updateCheck,
  onCheckUpdate,
}) {
  const buttonRef = useRef(null);

  // On window, because a click on the popover's empty space leaves focus on the body
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event) => {
      // An open favorite dialog handles Escape itself
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      onToggle();
      buttonRef.current.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, onToggle]);

  return (
    <>
      {/* Before the popover, so Tab moves from the button into it */}
      <button
        ref={buttonRef}
        type="button"
        className="customize-fab"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Icon name="sliders" size={14} />
        {t.customize}
      </button>

      {open && (
        <div className="customize-popover" role="dialog" aria-label={t.customize}>
          <h2 className="popover-title">{t.customize}</h2>

          <div className="popover-row">
            <span>{t.appearance}</span>
            <Segmented
              options={[
                ["dark", t.dark],
                ["light", t.light],
              ]}
              value={prefs.theme}
              onChange={(value) => onChange("theme", value)}
            />
          </div>

          <div className="popover-row">
            <span>{t.tabLayout}</span>
            <Segmented
              options={[
                ["horizontal", t.top],
                ["vertical", t.side],
              ]}
              value={prefs.tabLayout}
              onChange={(value) => onChange("tabLayout", value)}
            />
          </div>

          <div className="popover-row">
            <span>{t.glassBlur}</span>
            <Toggle
              label={t.glassBlur}
              checked={prefs.blurEnabled}
              onChange={(value) => onChange("blurEnabled", value)}
            />
          </div>

          <Slider
            label={t.blurIntensity}
            unit="px"
            range={BLUR_INTENSITY_RANGE}
            value={prefs.blurIntensity}
            disabled={!prefs.blurEnabled}
            onChange={(value) => onChange("blurIntensity", value)}
          />

          <Slider
            label={t.glassOpacity}
            unit="%"
            range={BLUR_OPACITY_RANGE}
            value={prefs.blurOpacity}
            onChange={(value) => onChange("blurOpacity", value)}
          />

          <div className="popover-field">
            <div className="popover-row">
              <span>{t.torProxy}</span>
              <Toggle
                label={t.torProxy}
                describedBy="tor-note"
                checked={prefs.torEnabled}
                onChange={(value) => onChange("torEnabled", value)}
              />
            </div>
            <p id="tor-note" className="popover-note">
              {t.torNote}
            </p>
          </div>

          <div className="popover-field">
            <div className="popover-row">
              <span>{t.heuristicTrackers}</span>
              <Toggle
                label={t.heuristicTrackers}
                describedBy="trackers-note"
                checked={prefs.trackersHeuristicEnabled}
                onChange={(value) => onChange("trackersHeuristicEnabled", value)}
              />
            </div>
            <p id="trackers-note" className="popover-note">
              {t.heuristicTrackersNote}
            </p>
          </div>

          <div className="popover-field">
            <div className="popover-row">
              <span>{t.localCdnToggle}</span>
              <Toggle
                label={t.localCdnToggle}
                describedBy="cdn-note"
                checked={prefs.cdnLocalEnabled}
                onChange={(value) => onChange("cdnLocalEnabled", value)}
              />
            </div>
            <p id="cdn-note" className="popover-note">
              {t.localCdnToggleNote}
            </p>
          </div>

          <div className="popover-field">
            <div className="popover-row">
              <span>{t.checkForUpdates}</span>
              <div className="update-controls">
                {onCheckUpdate && (
                  <button
                    type="button"
                    className="subtle-pill compact"
                    disabled={updateCheck?.status === "checking"}
                    onClick={onCheckUpdate}
                  >
                    {updateCheck?.status === "checking" ? t.checking : t.checkNow}
                  </button>
                )}
                <Toggle
                  label={t.checkForUpdates}
                  checked={prefs.updateCheckEnabled}
                  onChange={(value) => onChange("updateCheckEnabled", value)}
                />
              </div>
            </div>
            {/* Always there, so screen readers announce the result */}
            <p className="popover-note update-status" role="status">
              <UpdateStatus check={updateCheck} />
            </p>
          </div>
        </div>
      )}
    </>
  );
}
