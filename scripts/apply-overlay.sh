#!/usr/bin/env bash
#
# Copies the Sherry overlay into a Firefox Release checkout. Build pages/ first.
# Runs on macOS, Linux and Windows (Git Bash / MozillaBuild).
#
#   scripts/apply-overlay.sh [--dry-run] [--without-policies] [FIREFOX_DIR]
#
# --without-policies omits distribution/policies.json (and its moz.build
# entry in the checkout), so the packaged browser shows no "managed by
# your organisation" notice. uBlock Origin is then not force-installed:
# the bundled XPI alone does not install itself, so users install it from
# addons.mozilla.org by hand. See docs/ADBLOCK-BUNDLE.md.
#
# FIREFOX_DIR defaults to .engine/firefox. Patches are a separate step, see
# patches/README.md.
#
# Every copied file is recorded with its sha256 in
# FIREFOX_DIR/.sherry-overlay-manifest. On the next run, files that were copied
# before but are no longer in the overlay are removed (or, under
# browser/branding/sherry, restored from browser/branding/unofficial), but only
# when they still hash to what was copied: a file edited in the checkout, a
# symlink, or a path outside the overlay's own destinations is kept with a
# warning. Files never recorded in the manifest are never touched.

set -euo pipefail

usage() {
  echo "Usage: scripts/apply-overlay.sh [--dry-run] [--without-policies] [FIREFOX_DIR]"
}

die() {
  echo "error: $*" >&2
  exit 1
}

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target=""
dry_run=false
without_policies=false

for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    --without-policies) without_policies=true ;;
    -h | --help) usage; exit 0 ;;
    -*) usage >&2; die "unknown option: $arg" ;;
    *)
      [ -z "$target" ] || die "more than one target directory given"
      [ -n "$arg" ] || die "target directory is empty"
      target="$arg"
      ;;
  esac
done
target="${target:-$root/.engine/firefox}"

case "$(uname -s)" in
  Darwin) os=macos ;;
  Linux) os=linux ;;
  MINGW* | MSYS* | CYGWIN*) os=windows ;;
  *) die "unsupported OS: $(uname -s)" ;;
esac

# A dry run only shows the mapping, so the target does not have to exist yet.
target_exists=true
if [ -d "$target" ]; then
  target="$(cd "$target" && pwd)"
elif $dry_run; then
  target_exists=false
  echo "warning: target does not exist yet, showing the mapping only: $target" >&2
else
  die "no such directory: $target"
fi

firefox_checkout=false
if $target_exists && [ -f "$target/browser/base/content/browser.xhtml" ]; then
  firefox_checkout=true
elif $target_exists; then
  $dry_run || die "not a Firefox checkout: $target"
  echo "warning: not a Firefox checkout, showing the mapping only: $target"
fi

# Preflight: fail before touching the checkout when a source is missing, so a
# broken overlay never leaves a half-applied tree (or a start page whose
# assets were deleted but not replaced).
newtab=browser/base/content/sherry/newtab
pages_built=true

# Sources must be plain files/directories. A symlinked source used to be
# followed for single files and silently skipped inside trees, so the
# overlay could ship different (or missing) content than the repo shows.
require_dir() { # <path> <label>
  [ ! -L "$1" ] || die "source directory is a symlink: $2"
  [ -d "$1" ] || die "missing source directory: $2"
}
require_file() { # <path> <label>
  [ ! -L "$1" ] || die "source file is a symlink: $2"
  [ -f "$1" ] || die "missing source file: $2"
}
check_source_tree() { # <dir> <label>
  local bad
  bad="$(find "$1" \( -type l -o \( ! -type f ! -type d \) \) ! -name .DS_Store -print)" ||
    die "failed to list files under $2"
  if [ -n "$bad" ]; then
    echo "error: $2 contains symlinks or special files, which the overlay" \
      "would skip or follow silently:" >&2
    echo "$bad" >&2
    die "replace them with regular files: $2"
  fi
}

require_dir "$root/branding/sherry" "branding/sherry"
require_dir "$root/chrome" "chrome"
require_file "$root/build/mozconfig.base" "build/mozconfig.base"
require_file "$root/build/mozconfig.$os" "build/mozconfig.$os"
# moz.build and configure.sh carry the Sherry branding (app name, bundle
# id, distribution packaging). If they were missing, the unofficial copy
# below would silently supply Firefox's own instead.
require_file "$root/branding/sherry/moz.build" "branding/sherry/moz.build"
require_file "$root/branding/sherry/configure.sh" "branding/sherry/configure.sh"
check_source_tree "$root/branding/sherry" "branding/sherry"
check_source_tree "$root/chrome" "chrome"
if $without_policies; then
  echo "warning: --without-policies: policies.json will be omitted, so" \
    "uBlock Origin is not force-installed and the bundled XPI alone does" \
    "not install itself; users must install it from addons.mozilla.org." >&2
else
  # policies.json force-installs uBlock Origin. Without it the bundled XPI
  # alone does not install, so fail loudly instead of shipping a browser
  # whose ad blocking silently does nothing. Omitting it on purpose is
  # what --without-policies is for.
  require_file "$root/branding/sherry/distribution/policies.json" \
    "branding/sherry/distribution/policies.json (uBlock Origin force-install)"
fi
# The branding tree starts as a copy of unofficial when the checkout has
# no sherry/moz.build yet. Check that source now, not halfway through.
if $firefox_checkout && [ ! -f "$target/browser/branding/sherry/moz.build" ]; then
  [ ! -L "$target/browser/branding/unofficial" ] ||
    die "browser/branding/unofficial is a symlink in the checkout"
  [ -d "$target/browser/branding/unofficial" ] ||
    die "missing browser/branding/unofficial in the checkout: $target"
  [ -f "$target/browser/branding/unofficial/moz.build" ] ||
    die "missing browser/branding/unofficial/moz.build in the checkout: $target"
fi

if [ -L "$root/pages/dist/newtab.html" ] || [ -L "$root/pages/dist/assets" ]; then
  die "pages/dist contains a symlink; rebuild: cd pages && bun install && bun run build"
fi
if [ ! -f "$root/pages/dist/newtab.html" ]; then
  pages_built=false
  $dry_run || die "pages/dist is not built, run: cd pages && bun install && bun run build"
elif [ ! -d "$root/pages/dist/assets" ]; then
  pages_built=false
  $dry_run ||
    die "pages/dist/assets is missing, so the start page would ship without its JS/CSS; rebuild: cd pages && bun install && bun run build"
else
  check_source_tree "$root/pages/dist/assets" "pages/dist/assets"
  asset_count="$(find "$root/pages/dist/assets" -type f | wc -l)" ||
    die "failed to list files under pages/dist/assets"
  if [ "$asset_count" -eq 0 ]; then
    pages_built=false
    $dry_run ||
      die "pages/dist/assets is empty, so the start page would ship without its JS/CSS; rebuild: cd pages && bun install && bun run build"
  fi
fi

# Re-verify the bundled XPI before touching the checkout, so a corrupted
# or swapped file in third_party/ fails here instead of being bundled and
# only rejected by Gecko at install time.
xpi="uBlock0@raymondhill.net.xpi"
if [ -e "$root/third_party/extensions/$xpi" ]; then
  bash "$root/scripts/fetch-ublock.sh" --verify-file \
    "$root/third_party/extensions/$xpi" ||
    die "bundled XPI failed verification; re-fetch: scripts/fetch-ublock.sh"
fi

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
new_manifest="$tmp_dir/manifest"
: >"$new_manifest"
manifest_file="$target/.sherry-overlay-manifest"

file_hash() { # <file> -> sha256 hex
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# Refuses a destination that is, or passes through, a symlink in the
# checkout: cp would follow it and write outside the checkout, and the
# manifest would still record the innocent-looking path.
check_dest() { # <path in checkout>
  local rest="$1" part=""
  while [ -n "$rest" ]; do
    case "$rest" in
      */*) part="$part/${rest%%/*}"; rest="${rest#*/}" ;;
      *) part="$part/$rest"; rest="" ;;
    esac
    if [ -L "$target$part" ]; then
      die "destination crosses a symlink in the checkout: $1 (${part#/})"
    fi
  done
}

copy_file() { # <source> <path in checkout>
  local hash
  [ ! -L "$1" ] || die "source file is a symlink: ${1#"$root"/}"
  [ -f "$1" ] || die "source is not a regular file: ${1#"$root"/}"
  check_dest "$2"
  if [ -d "$target/$2" ]; then
    die "destination is a directory, refusing to copy into it: $2"
  fi
  if [ -e "$target/$2" ] && [ ! -f "$target/$2" ]; then
    die "destination is not a regular file: $2"
  fi
  echo "  ${1#"$root"/} -> $2"
  hash="$(file_hash "$1")" || die "failed to hash $1"
  printf '%s  %s\n' "$hash" "$2" >>"$new_manifest"
  $dry_run && return
  mkdir -p "$(dirname "$target/$2")"
  cp "$1" "$target/$2"
}

copy_tree() { # <source dir> <dir in checkout> [relative path to exclude]
  local file rel list="$tmp_dir/files" sorted="$tmp_dir/files.sorted"
  local exclude="${3:-}"
  [ ! -L "$1" ] || die "source directory is a symlink: $1"
  [ -d "$1" ] || die "missing source directory: $1"
  check_source_tree "$1" "${1#"$root"/}"
  # List to a file first: a find failure inside process substitution or a
  # pipeline would otherwise be lost and the tree copied only in part.
  find "$1" -type f ! -name .DS_Store >"$list" ||
    die "failed to list files under $1"
  LC_ALL=C sort "$list" >"$sorted" || die "failed to sort the file list for $1"
  [ -s "$sorted" ] || die "source directory is empty: ${1#"$root"/}"
  while IFS= read -r file; do
    rel="${file#"$1"/}"
    if [ -n "$exclude" ] && [ "$rel" = "$exclude" ]; then
      echo "  (excluded) ${file#"$root"/}"
      continue
    fi
    copy_file "$file" "$2/$rel"
  done <"$sorted"
}

# Only paths the overlay itself writes may ever be cleaned up, whatever a
# stale or hand-edited manifest claims.
is_overlay_path() { # <path in checkout>
  case "$1" in
    /* | *//* | */ | */../* | ../* | */.. | .. | *\\*) return 1 ;;
    mozconfig | mozconfig.base) return 0 ;;
    browser/branding/sherry/?* | browser/base/content/sherry/?*) return 0 ;;
    *) return 1 ;;
  esac
}

prune_empty_dirs() { # <file in checkout> ; real runs only
  local dir
  dir="$(dirname "$target/$1")"
  while [ "$dir" != "$target" ] &&
    [ "$dir" != "$target/browser/branding/sherry" ] &&
    [ "$dir" != "$target/browser/base/content/sherry" ]; do
    rmdir "$dir" 2>/dev/null || break
    dir="$(dirname "$dir")"
  done
}

# Removes (or restores from unofficial) one file a previous run copied that
# the overlay no longer contains. Anything that is not byte-identical to what
# was copied is left alone.
remove_stale_file() { # <recorded sha256> <path in checkout>
  local dest="$target/$2" unofficial="" current
  case "$2" in
    browser/branding/sherry/*)
      unofficial="$target/browser/branding/unofficial/${2#browser/branding/sherry/}"
      ;;
  esac
  if [ -L "$dest" ]; then
    echo "warning: keeping stale overlay path, it is now a symlink: $2" >&2
    return
  fi
  if [ -f "$dest" ]; then
    current="$(file_hash "$dest")" || die "failed to hash $dest"
    if [ "$current" != "$1" ]; then
      echo "warning: keeping stale overlay file, it was modified in the checkout" \
        "and will no longer be tracked: $2" >&2
      return
    fi
  elif [ -e "$dest" ]; then
    echo "warning: keeping stale overlay path, it is not a regular file: $2" >&2
    return
  fi
  if [ -n "$unofficial" ] && [ -f "$unofficial" ] && [ ! -L "$unofficial" ]; then
    echo "  restore from unofficial: $2"
    if ! $dry_run; then
      mkdir -p "$(dirname "$dest")"
      cp "$unofficial" "$dest"
    fi
  elif [ -f "$dest" ]; then
    echo "  remove stale overlay file: $2"
    if ! $dry_run; then
      rm "$dest"
      prune_empty_dirs "$2"
    fi
  fi
}

cleanup_stale_files() {
  local old_paths="$tmp_dir/old-paths" new_paths="$tmp_dir/new-paths"
  local stale_paths="$tmp_dir/stale-paths" line hash path
  if ! $target_exists; then
    echo "  (no target yet, nothing to clean up)"
    return
  fi
  if $dry_run && ! $pages_built; then
    echo "  (skipped: pages/dist is incomplete, so the new file list is too)"
    return
  fi
  if [ ! -f "$manifest_file" ]; then
    echo "  (no manifest from a previous run, nothing tracked to clean up)"
    return
  fi
  # Manifest lines are "<sha256>  <path>"; paths start at column 67.
  { grep -v '^#' "$manifest_file" | grep -v '^$' | cut -c67- || true; } |
    LC_ALL=C sort -u >"$old_paths"
  cut -c67- "$new_manifest" | LC_ALL=C sort -u >"$new_paths"
  LC_ALL=C comm -23 "$old_paths" "$new_paths" >"$stale_paths"
  if [ ! -s "$stale_paths" ]; then
    echo "  (none)"
    return
  fi
  while IFS= read -r line; do
    case "$line" in '' | '#'*) continue ;; esac
    hash="${line:0:64}"
    path="${line:66}"
    case "$hash" in
      *[!0-9a-f]* | '')
        echo "warning: ignoring malformed manifest line: $line" >&2
        continue
        ;;
    esac
    if [ "${#hash}" -ne 64 ] || [ "${line:64:2}" != "  " ] || ! is_overlay_path "$path"; then
      echo "warning: ignoring manifest entry outside the overlay: $path" >&2
      continue
    fi
    grep -Fxq -- "$path" "$stale_paths" || continue
    remove_stale_file "$hash" "$path"
  done <"$manifest_file"
}

write_manifest() {
  local entries="$tmp_dir/manifest.entries" count tmp_manifest
  awk '!seen[$0]++' "$new_manifest" >"$entries"
  count="$(wc -l <"$entries")"
  if $dry_run; then
    if $target_exists; then
      echo "  would record $count files in .sherry-overlay-manifest"
    fi
    return
  fi
  tmp_manifest="$(mktemp "$target/.sherry-overlay-manifest.XXXXXX")"
  {
    echo "# Files copied by scripts/apply-overlay.sh: <sha256>  <path in checkout>."
    echo "# Used to remove overlay files deleted since the previous run. Do not edit."
    cat "$entries"
  } >"$tmp_manifest"
  mv "$tmp_manifest" "$manifest_file"
  echo "  recorded $count files in .sherry-overlay-manifest"
}

echo "target: $target"
echo "os:     $os"

# branding/sherry only holds what Sherry changes: names (configure.sh, locales) and
# prefs. The rest (moz.build, icons, installer) starts as a copy of unofficial.
echo "branding:"
unofficial="$target/browser/branding/unofficial"
if [ ! -f "$target/browser/branding/sherry/moz.build" ]; then
  echo "  (checkout) browser/branding/unofficial/ -> browser/branding/sherry/"
  check_dest browser/branding/sherry
  if ! $dry_run; then
    [ -d "$unofficial" ] || die "missing $unofficial"
    mkdir -p "$target/browser/branding/sherry"
    cp -R "$unofficial/." "$target/browser/branding/sherry/"
  fi
fi
if $without_policies; then
  copy_tree "$root/branding/sherry" browser/branding/sherry \
    distribution/policies.json
  # branding/sherry/moz.build packages policies.json unconditionally, so
  # omitting the file alone would break the build. Drop that one entry
  # from the checkout copy (the manifest still records the source hash;
  # the next run recopies and re-strips). Fail loudly if the entry is not
  # found, rather than shipping a moz.build that references a missing file.
  echo "  (checkout) drop policies.json from browser/branding/sherry/moz.build"
  if ! $dry_run; then
    moz_build="$target/browser/branding/sherry/moz.build"
    grep -q 'distribution/policies\.json' "$moz_build" ||
      die "policies.json entry not found in $moz_build; update apply-overlay.sh"
    grep -v 'distribution/policies\.json' "$moz_build" >"$tmp_dir/moz.build"
    mv "$tmp_dir/moz.build" "$moz_build"
  fi
else
  copy_tree "$root/branding/sherry" browser/branding/sherry
fi

# The XPI is not in git: it is copied only when fetched, and removed first so
# the checkout never keeps an old one. It is re-verified here (ID, signed
# manifest digest chain) so a corrupted or swapped file in third_party/
# is caught before it is bundled, not by Gecko at install time.
echo "uBlock Origin:"
extensions=browser/branding/sherry/distribution/extensions
check_dest "$extensions"
echo "  (checkout) remove $extensions/"
$dry_run || rm -rf "${target:?}/$extensions"
if [ -e "$root/third_party/extensions/$xpi" ]; then
  copy_file "$root/third_party/extensions/$xpi" "$extensions/$xpi"
elif $without_policies; then
  echo "warning: uBlock Origin XPI is not bundled and --without-policies" \
    "removes the first-run download too, so this build has no uBlock" \
    "Origin until a user installs it from addons.mozilla.org." >&2
else
  echo "warning: uBlock Origin XPI is not bundled; policies.json will download the" \
    "pinned version from addons.mozilla.org on first run (needs network)." \
    "To bundle it instead, run: scripts/fetch-ublock.sh" >&2
fi

echo "chrome:"
copy_tree "$root/chrome" browser/base/content/sherry

# newtab.html and its hashed assets. Removed first, or old bundles would pile up.
echo "pages:"
if $pages_built; then
  check_dest "$newtab"
  echo "  (checkout) remove $newtab/"
  $dry_run || rm -rf "${target:?}/$newtab"
  copy_file "$root/pages/dist/newtab.html" "$newtab/newtab.html"
  copy_tree "$root/pages/dist/assets" "$newtab/assets"
else
  echo "warning: pages/dist is not built or its assets are missing," \
    "a real run stops before writing anything" >&2
fi

echo "mozconfig:"
copy_file "$root/build/mozconfig.base" mozconfig.base
copy_file "$root/build/mozconfig.$os" mozconfig

echo "stale overlay files:"
cleanup_stale_files
if $without_policies && ! $dry_run &&
  [ -e "$target/browser/branding/sherry/distribution/policies.json" ]; then
  # Tracked copies are removed by the stale cleanup above. Anything left
  # was edited or placed by hand, so it is kept, but it will still take
  # effect and show the managed-browser notice.
  echo "warning: browser/branding/sherry/distribution/policies.json still" \
    "exists in the checkout (edited or untracked, so it was kept) and" \
    "will still apply; remove it by hand for --without-policies to" \
    "take effect." >&2
fi
echo "manifest:"
write_manifest

if $dry_run; then
  echo "dry run: nothing was written"
else
  echo "done. Apply patches/ next, see patches/README.md"
fi
