import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BLUR_INTENSITY_RANGE,
  BLUR_OPACITY_RANGE,
  clampRange,
} from "@chrome/scripts/sherry-prefs.mjs";
import { displayHost, firstGrapheme } from "./display-text.js";
import {
  MAX_FAVORITES,
  defaultName,
  favoriteUrlKey,
  favoritesStorageCorrupt,
  isKnownIcon,
  loadFavorites,
  normalizeUrl,
  readLatestFavorites,
  saveFavorites,
  toHref,
  watchFavorites,
} from "./favorites.js";
import Icon from "./Icon.jsx";
import { t } from "./strings.js";

// A real link, unless the browser shell preview handles the navigation itself
// Exit animations (DESIGN.md §5): 120ms ease-in, then unmount. Reduced
// motion skips the wait entirely, or the surface would sit still and vanish
const EXIT_MS = 120;
const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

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
  const urlInputRef = useRef(null);
  const [name, setName] = useState(favorite?.name ?? "");
  const [url, setUrl] = useState(favorite?.url ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    // The URL is the one required field (the name is optional), so focus
    // starts there instead of on Name; editing selects the current address
    urlInputRef.current?.focus();
    if (favorite) urlInputRef.current?.select();
    return () => dialog.close();
    // Mount only: `favorite` is fixed for the life of this dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimerRef.current), []);

  // Stay mounted (and modal, so focus stays trapped) for the exit
  // animation; the parent unmounts us and returns focus when it ends.
  // `saved` tells the parent the save already chose where focus goes.
  // While a save is in flight, Escape and backdrop clicks must not close:
  // the write would land (or fail) with nobody left to hear the result,
  // and the typed input would be thrown away either way. Only the save
  // itself, reporting success, may close then.
  const requestClose = (saved = false) => {
    if (closing || (saving && !saved)) return;
    if (prefersReducedMotion()) {
      onClose(saved);
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => onClose(saved), EXIT_MS);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving || closing) return;
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError(t.invalidUrl);
      urlInputRef.current?.focus();
      return;
    }
    // www/bare, http/https and the like are the same favorite
    const key = favoriteUrlKey(normalized);
    if (
      favorites.some((fav) => fav.url !== favorite?.url && favoriteUrlKey(fav.url) === key)
    ) {
      setError(t.duplicateUrl);
      urlInputRef.current?.focus();
      return;
    }
    setSaving(true);
    let failure = null;
    try {
      // The parent re-reads the stored list before merging, so another tab's
      // changes win; it answers with an error to show, or null when saved
      failure = await onSave({
        name: name.trim() || defaultName(normalized),
        url: normalized,
        // The icon belongs to the site, not to the name
        icon: favorite?.url === normalized ? favorite.icon : undefined,
      });
      if (failure) setError(failure);
      else requestClose(true);
    } finally {
      setSaving(false);
    }
    // Disabling the inputs during the save dropped focus to <body>; a
    // failed save puts it back where the fix belongs, once re-enabled
    if (failure) requestAnimationFrame(() => urlInputRef.current?.focus());
  };

  return (
    <dialog
      ref={dialogRef}
      className={`favorite-dialog ${closing ? "closing" : ""}`}
      aria-labelledby="favorite-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      // Only the backdrop reports the dialog itself: the form covers the
      // rest. Left button only — a right-click for the context menu (or a
      // middle-click) on the backdrop must not throw the typed input away
      onMouseDown={(event) =>
        event.button === 0 && event.target === event.currentTarget && requestClose()
      }
    >
      <form className="favorite-form" noValidate aria-busy={saving} onSubmit={submit}>
        <h2 id="favorite-dialog-title" className="popover-title">
          {favorite ? t.editFavorite : t.addFavorite}
        </h2>
        <label className="favorite-field">
          {t.name}
          <input
            value={name}
            disabled={saving}
            onChange={(event) => setName(event.target.value)}
            placeholder={t.optional}
            // No maxLength: it counts UTF-16 units and could cut an emoji
            // in half. Saving caps the name at 60 graphemes instead
            autoComplete="off"
          />
        </label>
        <label className="favorite-field">
          {t.url}
          <input
            ref={urlInputRef}
            value={url}
            disabled={saving}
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
          <button
            type="button"
            className="subtle-pill"
            onClick={() => requestClose()}
            disabled={saving}
          >
            {t.cancel}
          </button>
          <button type="submit" className="subtle-pill primary" disabled={saving}>
            {saving ? t.saving : favorite ? t.save : t.add}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function FavoriteTile({ favorite }) {
  // An icon name this build does not know gets the site initial, not an
  // empty tile; the initial is a whole grapheme, never half an emoji
  const initial =
    firstGrapheme(favorite.name) || firstGrapheme(displayHost(favorite.url)) || "?";
  return (
    <>
      <span className="fav-tile">
        {isKnownIcon(favorite.icon) ? (
          <Icon name={favorite.icon} size={24} />
        ) : (
          <span className="fav-letter" aria-hidden="true">
            {initial.toUpperCase()}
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
  // A corrupt stored list loads empty (never as the defaults); say why
  const [notice, setNotice] = useState(() =>
    favoritesStorageCorrupt() ? t.favoritesCorrupt : "",
  );
  // Removals offered back for a while instead of asking "are you sure?"
  // before every delete: a stack of { favorite, index }, so deleting
  // several in a row can undo each of them, most recent first
  const [undoStack, setUndoStack] = useState([]);
  // Saves run one at a time, each merging into the list as stored then
  const queueRef = useRef(Promise.resolve());
  const gridRef = useRef(null);
  // Where keyboard focus should land once the dialog closes or a tile is
  // deleted: { kind: "favorite" | "remove" | "add", url? }. Without this,
  // closing the dialog or removing the focused button drops focus to <body>
  // and the next Tab restarts from the top of the page
  const pendingFocusRef = useRef(null);
  const dialogReturnFocusRef = useRef(null);
  // Last grid positions by favorite, for sliding tiles to their new spots
  // instead of teleporting when the list changes (add/remove/other tab)
  const flipPositionsRef = useRef(new Map());

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const next = new Map();
    for (const child of grid.children) {
      const key = child.dataset.flipKey;
      if (!key) continue;
      const position = { x: child.offsetLeft, y: child.offsetTop };
      next.set(key, position);
      if (prefersReducedMotion()) continue;
      const previous = flipPositionsRef.current.get(key);
      if (previous) {
        const dx = previous.x - position.x;
        const dy = previous.y - position.y;
        if (dx || dy) {
          child.animate(
            [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
            { duration: 180, easing: "ease" },
          );
        }
      } else if (flipPositionsRef.current.size > 0) {
        // A genuinely new tile fades in; the first render does not
        child.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease" });
      }
    }
    flipPositionsRef.current = next;
  }, [favorites, editing]);

  useEffect(
    () =>
      watchFavorites((next, { corrupt }) => {
        setFavorites(next);
        setNotice((prev) =>
          corrupt ? t.favoritesCorrupt : prev === t.favoritesCorrupt ? "" : prev,
        );
      }),
    [],
  );

  // The undo offer expires, unless keyboard focus is on its button —
  // removing a focused control would drop focus to <body>
  useEffect(() => {
    if (undoStack.length === 0) return;
    let timer = 0;
    const expire = () => {
      if (document.activeElement?.hasAttribute("data-fav-undo")) {
        timer = window.setTimeout(expire, 4000);
        return;
      }
      setUndoStack([]);
    };
    timer = window.setTimeout(expire, 10000);
    return () => window.clearTimeout(timer);
  }, [undoStack]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || dialog) return;
    const grid = gridRef.current;
    if (!grid) return;
    // The user already moved focus outside the grid while the save ran:
    // restoring now would steal it back. Focus the browser itself returned
    // to the dialog's trigger (inside the grid) does not count
    const active = document.activeElement;
    if (
      active &&
      active !== document.body &&
      active.isConnected &&
      !grid.contains(active) &&
      // The undo button lives outside the grid and is about to unmount;
      // its focus is exactly the one that needs handing to the tile
      !active.hasAttribute("data-fav-undo")
    ) {
      pendingFocusRef.current = null;
      return;
    }
    const byUrl = (selector) =>
      [...grid.querySelectorAll(selector)].find((el) => el.dataset.favoriteUrl === pending.url);
    const target =
      (pending.kind === "remove" && byUrl("[data-fav-remove]")) ||
      (pending.kind === "favorite" && byUrl("[data-fav-item]")) ||
      grid.querySelector("[data-fav-add]");
    pendingFocusRef.current = null;
    target?.focus();
  }, [dialog, favorites, editing]);

  const enqueue = (operation) => {
    const run = queueRef.current.then(operation, operation);
    queueRef.current = run.catch(() => {});
    return run;
  };

  // Another tab may have changed the list since this one rendered (or since
  // the dialog opened). Merging into the stored list keeps its deletions
  // deleted and its additions present. Null means storage is unreadable:
  // merging into the list on screen then could write the first-run defaults
  // (shown when the read was blocked) over the real stored list, so saves
  // refuse instead of guessing.
  const refreshLatest = () => {
    const latest = readLatestFavorites();
    if (!latest) return null;
    setFavorites(latest);
    if (favoritesStorageCorrupt()) setNotice(t.favoritesCorrupt);
    return latest;
  };

  const applySave = async (next, previous) => {
    try {
      setFavorites(await saveFavorites(next));
      setNotice("");
      return null;
    } catch (error) {
      console.error(error);
      setFavorites(previous);
      setNotice(t.favoritesSaveFailed);
      return t.favoritesSaveFailed;
    }
  };

  const save = (saved) =>
    enqueue(async () => {
      const latest = refreshLatest();
      if (!latest) return t.favoritesSaveFailed;
      const key = favoriteUrlKey(saved.url);
      if (dialog.favorite) {
        const index = latest.findIndex((fav) => fav.url === dialog.favorite.url);
        if (index === -1) {
          // Deleted in another tab while editing: do not resurrect it
          setFavorites(latest);
          return t.favoriteRemovedElsewhere;
        }
        if (latest.some((fav, i) => i !== index && favoriteUrlKey(fav.url) === key)) {
          setFavorites(latest);
          return t.duplicateUrl;
        }
        const failure = await applySave(latest.with(index, saved), latest);
        // The dialog animates out, then calls closeDialog(true)
        if (!failure) {
          pendingFocusRef.current = { kind: "favorite", url: saved.url };
          setUndoStack([]);
        }
        return failure;
      }
      if (latest.length >= MAX_FAVORITES) {
        setFavorites(latest);
        return t.favoritesLimit(MAX_FAVORITES);
      }
      if (latest.some((fav) => favoriteUrlKey(fav.url) === key)) {
        setFavorites(latest);
        return t.duplicateUrl;
      }
      const failure = await applySave([...latest, saved], latest);
      if (!failure) {
        pendingFocusRef.current = { kind: "favorite", url: saved.url };
        setUndoStack([]);
      }
      return failure;
    });

  const remove = (favorite, trigger) =>
    enqueue(async () => {
      const latest = refreshLatest();
      if (!latest) {
        setNotice(t.favoritesSaveFailed);
        return;
      }
      const index = latest.findIndex((fav) => fav.url === favorite.url);
      const next = latest.filter((fav) => fav.url !== favorite.url);
      if (next.length === latest.length) {
        setFavorites(latest);
        return;
      }
      // Only a focused remove button needs its focus handed on: to the
      // next favorite's remove button, or the Add tile when none remain
      if (trigger && document.activeElement === trigger) {
        const neighbor = next[index] ?? next[index - 1];
        pendingFocusRef.current = neighbor
          ? { kind: "remove", url: neighbor.url }
          : { kind: "add" };
      }
      const failure = await applySave(next, latest);
      if (failure) {
        if (trigger?.isConnected) {
          // The list was put back: focus belongs on the original button,
          // not on the neighbor the successful path would have chosen
          pendingFocusRef.current = null;
          trigger.focus();
        }
      } else {
        // Offer the removal back at its old spot instead of confirming first
        setUndoStack((prev) => [...prev, { favorite: latest[index], index }]);
      }
    });

  const undoRemove = () => {
    const entry = undoStack.at(-1);
    if (!entry) return;
    const { favorite, index } = entry;
    const dropEntry = () =>
      setUndoStack((prev) => {
        const at = prev.map((item) => item.favorite.url).lastIndexOf(favorite.url);
        return at === -1 ? prev : prev.toSpliced(at, 1);
      });
    enqueue(async () => {
      const latest = refreshLatest();
      if (!latest) {
        setNotice(t.favoritesSaveFailed);
        return;
      }
      const key = favoriteUrlKey(favorite.url);
      if (latest.some((fav) => favoriteUrlKey(fav.url) === key)) {
        // Already back, perhaps re-added in another tab
        dropEntry();
        return;
      }
      if (latest.length >= MAX_FAVORITES) {
        setNotice(t.favoritesLimit(MAX_FAVORITES));
        return;
      }
      const next = latest.toSpliced(Math.min(index, latest.length), 0, favorite);
      const failure = await applySave(next, latest);
      if (!failure) {
        dropEntry();
        pendingFocusRef.current = { kind: "favorite", url: favorite.url };
      }
    });
  };

  const openAdd = () => {
    const latest = refreshLatest() ?? favorites;
    if (latest.length >= MAX_FAVORITES) {
      setNotice(t.favoritesLimit(MAX_FAVORITES));
      return;
    }
    if (!favoritesStorageCorrupt()) setNotice("");
    dialogReturnFocusRef.current = { kind: "add" };
    setDialog({});
  };

  const openEdit = (favorite) => {
    const latest = refreshLatest() ?? favorites;
    const current = latest.find((fav) => fav.url === favorite.url);
    if (!current) {
      setNotice(t.favoriteRemovedElsewhere);
      return;
    }
    if (!favoritesStorageCorrupt()) setNotice("");
    dialogReturnFocusRef.current = { kind: "favorite", url: current.url };
    setDialog({ favorite: current });
  };

  // Cancel, Escape and backdrop clicks all land here, after the exit
  // animation: focus goes back to the tile (or Add button) that opened the
  // dialog. A save already picked its target (the saved tile), so it keeps it
  const closeDialog = (saved) => {
    if (!saved) pendingFocusRef.current = dialogReturnFocusRef.current;
    setDialog(null);
  };

  const atLimit = favorites.length >= MAX_FAVORITES;

  return (
    <div>
      <div className="favorites-header">
        <h2 className="favorites-title">{t.favorites}</h2>
        <button
          type="button"
          className="subtle-pill"
          aria-pressed={editing}
          onClick={() => setEditing((v) => !v)}
        >
          {editing ? t.done : t.edit}
        </button>
      </div>

      {(notice || atLimit || undoStack.length > 0) && (
        <p className="favorites-notice" role={notice ? "alert" : "status"}>
          <span>
            {notice ||
              (undoStack.length > 1
                ? t.favoritesRemovedCount(undoStack.length)
                : undoStack.length === 1
                  ? t.favoriteRemoved(undoStack[0].favorite.name)
                  : t.favoritesLimit(MAX_FAVORITES))}
          </span>
          {undoStack.length > 0 && !notice && (
            <button
              type="button"
              className="subtle-pill compact"
              data-fav-undo=""
              onClick={undoRemove}
            >
              {t.undo}
            </button>
          )}
        </p>
      )}

      {favorites.length === 0 && (
        <p className="containers-note favorites-empty">{t.favoritesEmpty}</p>
      )}

      <div className="favorites-grid" ref={gridRef}>
        {favorites.map((fav) =>
          editing ? (
            <div key={fav.url} className="fav-cell" data-flip-key={fav.url}>
              <button
                type="button"
                className="fav-item"
                data-fav-item=""
                data-favorite-url={fav.url}
                aria-label={t.editItem(fav.name)}
                onClick={() => openEdit(fav)}
              >
                <FavoriteTile favorite={fav} />
              </button>
              <button
                type="button"
                className="fav-remove"
                data-fav-remove=""
                data-favorite-url={fav.url}
                aria-label={t.removeItem(fav.name)}
                onClick={(event) => remove(fav, event.currentTarget)}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          ) : (
            <SiteLink
              key={fav.url}
              site={fav}
              onOpen={onOpen}
              className="fav-item"
              data-fav-item=""
              data-favorite-url={fav.url}
              data-flip-key={fav.url}
            >
              <FavoriteTile favorite={fav} />
            </SiteLink>
          ),
        )}
        <button
          type="button"
          className="fav-item"
          data-fav-add=""
          data-flip-key="__add"
          onClick={openAdd}
        >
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
          onClose={closeDialog}
        />
      )}
    </div>
  );
}

function Containers({ state, onOpen, onManage, onRetry }) {
  const { containers, currentUserContextId } = state.value;
  return (
    <div className="containers-section">
      <div className="favorites-header">
        <h2 className="favorites-title">{t.containers}</h2>
        {onManage && (
          <button type="button" className="subtle-pill" onClick={onManage}>
            {t.manageContainers}
          </button>
        )}
      </div>
      <p className="containers-note">{t.containersNote}</p>
      {state.status === "loading" ? (
        <p className="containers-note containers-placeholder" role="status">
          {t.loading}
        </p>
      ) : state.status === "error" ? (
        <p className="containers-note containers-placeholder" role="alert">
          {t.loadFailed}{" "}
          {onRetry && (
            <button type="button" className="subtle-pill compact" onClick={onRetry}>
              {t.retry}
            </button>
          )}
        </p>
      ) : (
        <>
          <div className="containers-row">
            <button
              type="button"
              className={`container-chip ${currentUserContextId === 0 ? "active" : ""}`}
              aria-current={currentUserContextId === 0 ? "true" : undefined}
              disabled={!onOpen}
              onClick={() => onOpen?.(0)}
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
                aria-current={
                  currentUserContextId === container.userContextId ? "true" : undefined
                }
                disabled={!onOpen}
                onClick={() => onOpen?.(container.userContextId)}
              >
                <span className="container-dot" data-color={container.color} />
                {container.name}
              </button>
            ))}
          </div>
          {containers.length === 0 && (
            <p className="containers-note containers-empty">{t.containersEmpty}</p>
          )}
        </>
      )}
    </div>
  );
}

const TRACKER_ACTION_LABEL = {
  // No label for the default: the meta already says how often it blocked
  block: () => null,
  cookieblock: () => t.trackerActionCookieBlock,
  allow: () => t.trackerActionAllowed,
};

/* Learned tracker domains with an allow toggle each (setAllowed) */
function TrackerDomains({ state, notice, pendingDomains, onToggle, onRetry }) {
  return (
    <div className="tracker-domains">
      <div className="favorites-header">
        <h2 className="favorites-title">{t.trackerDomains}</h2>
      </div>
      <p className="containers-note">{t.trackerDomainsNote}</p>
      {notice && (
        <p className="favorites-notice" role="alert">
          {notice}
        </p>
      )}
      {state.status === "loading" ? (
        <p className="containers-note" role="status">
          {t.loading}
        </p>
      ) : state.status === "error" ? (
        <p className="containers-note" role="alert">
          {t.loadFailed}{" "}
          {onRetry && (
            <button type="button" className="subtle-pill compact" onClick={onRetry}>
              {t.retry}
            </button>
          )}
        </p>
      ) : state.value.length === 0 ? (
        <p className="containers-note">{t.trackerDomainsEmpty}</p>
      ) : (
        <ul className="tracker-domain-list">
          {state.value.map((entry) => (
            <li key={entry.domain} className="tracker-domain-row">
              <span className="tracker-domain-main">
                <span className="tracker-domain-name" title={entry.domain}>
                  {displayHost(entry.domain)}
                </span>
                <span className="tracker-domain-meta">
                  {(() => {
                    const label = (
                      TRACKER_ACTION_LABEL[entry.action] ?? TRACKER_ACTION_LABEL.block
                    )();
                    return label ? `${label} · ` : "";
                  })()}
                  {t.trackerDomainMeta(entry.blocked ?? 0, entry.sites?.length ?? 0)}
                </span>
              </span>
              <Toggle
                label={t.trackerAllow(displayHost(entry.domain))}
                checked={Boolean(entry.allowed)}
                disabled={pendingDomains?.has(entry.domain)}
                onChange={(value) => onToggle(entry.domain, value)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Parent-process data arrives as { status, value }; the shell preview passes
// plain values, which are simply ready
const asState = (value, fallback) =>
  value && typeof value === "object" && "status" in value
    ? value
    : { status: "ready", value: value ?? fallback };

const statusValue = (state, readyText) =>
  state.status === "loading" ? t.loading : state.status === "error" ? t.loadFailed : readyText;

export const StartPage = memo(function StartPage({
  trackersBlocked,
  privacyStats,
  containers,
  currentUserContextId = 0,
  trackerDomains,
  trackerNotice,
  pendingDomains,
  onToggleTrackerDomain,
  onRetryTrackerDomains,
  onRetryContainers,
  update,
  onOpen,
  onOpenPrivacyReport,
  onOpenContainer,
  onOpenContainerSettings,
}) {
  const trackersState = asState(trackersBlocked, 0);
  const privacyState = asState(privacyStats, null);
  const containersState = Array.isArray(containers)
    ? { status: "ready", value: { containers, currentUserContextId } }
    : asState(containers, { containers: [], currentUserContextId });
  const stats = privacyState.value;

  // A button only when something can open the report; in the no-bridge
  // preview it is a static card like its neighbours, chevron and all gone
  const privacyCard = (
    <>
      <span className="card-top">
        <span className="card-top-left">
          <Icon name="shield" size={14} />
          {t.privacyReport}
        </span>
        {onOpenPrivacyReport && <Icon name="chevron" size={14} />}
      </span>
      <span className="card-value card-value-async" key={trackersState.status}>
        {statusValue(trackersState, t.trackersPrevented(trackersState.value ?? 0))}
      </span>
      <span className="card-meta">{t.last7Days}</span>
    </>
  );

  return (
    <section className="start-page">
      <div className="start-hero">
        <h1 className="start-title">Sherry Browser</h1>
        <p className="start-subtitle">{t.subtitle}</p>
        {update?.url && update?.version && (
          <a className="subtle-pill update-pill" href={update.url} rel="noreferrer">
            {t.updateAvailable(update.version)}
          </a>
        )}
      </div>

      <Favorites onOpen={onOpen} />

      {/* Shown whenever container data is passed; without a handler (the
          no-bridge preview) the chips render disabled, not dead */}
      {containers !== undefined && (
        <Containers
          state={containersState}
          onOpen={onOpenContainer}
          onManage={onOpenContainerSettings}
          onRetry={onRetryContainers}
        />
      )}

      <div className="summary-grid">
        {onOpenPrivacyReport ? (
          <button type="button" className="glass-card" onClick={onOpenPrivacyReport}>
            {privacyCard}
          </button>
        ) : (
          <div className="glass-card static">{privacyCard}</div>
        )}

        <div className="glass-card static">
          <span className="card-top">
            <span className="card-top-left">
              <Icon name="shield" size={14} />
              {t.learnedTrackers}
            </span>
          </span>
          <span className="card-value card-value-async" key={privacyState.status}>
            {statusValue(privacyState, t.trackersBlockedCount(stats?.blockedRequests ?? 0))}
          </span>
          <span className="card-meta">
            {privacyState.status === "ready" ? t.learnedDomains(stats?.trackers ?? 0) : "\u00a0"}
          </span>
        </div>

        <div className="glass-card static">
          <span className="card-top">
            <span className="card-top-left">
              <Icon name="grid" size={14} />
              {t.localCdn}
            </span>
          </span>
          <span className="card-value card-value-async" key={privacyState.status}>
            {statusValue(privacyState, t.cdnServedCount(stats?.cdnServed ?? 0))}
          </span>
          <span className="card-meta">{t.localCdnNote}</span>
        </div>
      </div>

      {trackerDomains !== undefined && onToggleTrackerDomain && (
        <TrackerDomains
          state={asState(trackerDomains, [])}
          notice={trackerNotice}
          pendingDomains={pendingDomains}
          onToggle={onToggleTrackerDomain}
          onRetry={onRetryTrackerDomains}
        />
      )}
    </section>
  );
});

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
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

function Toggle({ label, describedBy, checked, disabled, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      className={`mono-toggle ${checked ? "on" : ""} ${disabled ? "disabled" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="mono-toggle-thumb" />
    </button>
  );
}

function Slider({ label, unit, range, value, disabled, onChange }) {
  const { min, max } = range;
  // A hand-edited pref can be out of range (blur 999): show the clamped
  // value the renderer is using, not the raw one
  const shown = clampRange(value, range, min);
  return (
    <label className={`popover-field ${disabled ? "disabled" : ""}`}>
      <span className="popover-row">
        {label}
        <span className="popover-value">
          {shown}
          {unit}
        </span>
      </span>
      <input
        type="range"
        className="mono-range"
        min={min}
        max={max}
        value={shown}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${shown}${unit}`}
        style={{ "--fill": `${((shown - min) / (max - min)) * 100}%` }}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

function UpdateStatus({ check }) {
  switch (check?.status) {
    case "checking":
      return t.checking;
    case "latest":
      return t.updateLatest(check.version);
    case "available":
      return check.url ? (
        <a className="subtle-pill update-pill compact" href={check.url} rel="noreferrer">
          {t.updateFound(check.version)}
        </a>
      ) : (
        t.updateFound(check.version)
      );
    case "none":
      return t.updateNone(check.version);
    case "prerelease":
      return check.url ? (
        <a className="subtle-pill update-pill compact" href={check.url} rel="noreferrer">
          {t.updatePrerelease(check.version)}
        </a>
      ) : (
        t.updatePrerelease(check.version)
      );
    case "disabled":
      return t.updateDisabled;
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
  pendingPrefs,
  prefError,
  updateCheck,
  onCheckUpdate,
  // No browser behind this page: Tor/update/tracker/CDN toggles would do
  // nothing, so they are disabled and labelled instead of looking real
  preview = false,
}) {
  const buttonRef = useRef(null);
  const popoverRef = useRef(null);

  // Closing keeps the popover mounted for its exit animation. Adjusting
  // state during render (React's pattern for prop changes) means the very
  // commit that flips `open` already renders the closing surface, instead
  // of unmounting it and remounting a frame later
  const [closing, setClosing] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setClosing(!open && !prefersReducedMotion());
  }
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setClosing(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  // Focus leaves with the popover, not after it: inert drops a focused
  // descendant to <body>, so park focus on the toggle before paint. A press
  // on another control still wins, as it focuses on mousedown after this
  useLayoutEffect(() => {
    if (!closing) return;
    const active = document.activeElement;
    if (!active || active === document.body || popoverRef.current?.contains(active)) {
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [closing]);

  // Opening moves focus into the popover (its first control), so keyboard
  // and screen-reader users land where the new content is
  useEffect(() => {
    if (!open) return;
    popoverRef.current
      ?.querySelector("button:not([disabled]), input:not([disabled]), a[href]")
      ?.focus({ preventScroll: true });
  }, [open]);

  // On window, because a click on the popover's empty space leaves focus on the body
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event) => {
      // An open favorite dialog handles Escape itself
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      onToggle();
      buttonRef.current.focus();
    };
    // A press anywhere else dismisses the popover; the click itself still
    // lands where it was aimed. The toggle buttons are excluded so their
    // own click closes instead of close-then-reopen, and a modal favorite
    // dialog above the popover keeps its backdrop clicks to itself
    const closeOnOutsidePress = (event) => {
      if (document.querySelector("dialog[open]")) return;
      if (popoverRef.current?.contains(event.target)) return;
      if (event.target.closest?.("[data-customize-toggle]")) return;
      const hadFocus = popoverRef.current?.contains(document.activeElement);
      onToggle();
      // Focus was inside the popover that just unmounted: park it on the
      // toggle button instead of dropping it to <body>. The layout effect
      // parks it before paint, but a press on non-focusable background then
      // moves focus to <body> on mousedown, after pointerdown. Re-park on
      // the next tick if that happened; a press on another control still
      // wins, because then the active element is that control, not <body>
      if (hadFocus) {
        buttonRef.current?.focus({ preventScroll: true });
        window.setTimeout(() => {
          if (document.activeElement === document.body) {
            buttonRef.current?.focus({ preventScroll: true });
          }
        }, 0);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOnOutsidePress, true);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOnOutsidePress, true);
    };
  }, [open, onToggle]);

  return (
    <>
      {/* Before the popover, so Tab moves from the button into it */}
      <button
        ref={buttonRef}
        type="button"
        className="customize-fab"
        data-customize-toggle=""
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="customize-popover"
        onClick={onToggle}
      >
        <Icon name="sliders" size={14} />
        {t.customize}
      </button>

      {(open || closing) && (
        <div
          ref={popoverRef}
          id="customize-popover"
          className={`customize-popover ${closing ? "closing" : ""}`}
          role="dialog"
          aria-label={t.customize}
          aria-hidden={closing || undefined}
          inert={closing || undefined}
          onBlur={(event) => {
            // Non-modal, but tabbing away closes it rather than leaving
            // it floating over wherever focus went (the toggle counts as
            // inside, so Shift+Tab back to it does not close)
            const next = event.relatedTarget;
            if (
              open &&
              next &&
              !event.currentTarget.contains(next) &&
              !buttonRef.current?.contains(next)
            ) {
              onToggle();
            }
          }}
        >
          <h2 className="popover-title">{t.customize}</h2>
          {preview && (
            <p className="popover-note" role="status">
              {t.previewSettingsNote}
            </p>
          )}
          {prefError && (
            <p className="popover-note pref-error-inline" role="alert">
              {prefError}
            </p>
          )}

          <div className="popover-row">
            <span>{t.appearance}</span>
            <Segmented
              label={t.appearance}
              options={[
                ["dark", t.dark],
                ["light", t.light],
                ["system", t.system],
              ]}
              value={prefs.theme}
              onChange={(value) => onChange("theme", value)}
            />
          </div>

          <div className="popover-row">
            <span>{t.tabLayout}</span>
            <Segmented
              label={t.tabLayout}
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
                disabled={preview || pendingPrefs?.has("torEnabled")}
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
                disabled={preview}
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
                disabled={preview}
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
                    disabled={!prefs.updateCheckEnabled || updateCheck?.status === "checking"}
                    onClick={onCheckUpdate}
                  >
                    {updateCheck?.status === "checking" ? t.checking : t.checkNow}
                  </button>
                )}
                <Toggle
                  label={t.checkForUpdates}
                  disabled={preview}
                  checked={prefs.updateCheckEnabled}
                  onChange={(value) => onChange("updateCheckEnabled", value)}
                />
              </div>
            </div>
            {/* Always there, so screen readers announce the result */}
            <p className="popover-note update-status" role="status">
              {preview ? null : prefs.updateCheckEnabled ? (
                <UpdateStatus check={updateCheck} />
              ) : (
                t.updateDisabled
              )}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
