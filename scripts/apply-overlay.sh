#!/usr/bin/env bash
#
# Copies the Sherry overlay into a Firefox Release checkout. Build pages/ first.
# Runs on macOS, Linux and Windows (Git Bash / MozillaBuild).
#
#   scripts/apply-overlay.sh [--dry-run] [FIREFOX_DIR]
#
# FIREFOX_DIR defaults to .engine/firefox. Patches are a separate step, see
# patches/README.md.

set -euo pipefail

usage() {
  echo "Usage: scripts/apply-overlay.sh [--dry-run] [FIREFOX_DIR]"
}

die() {
  echo "error: $*" >&2
  exit 1
}

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target=""
dry_run=false

for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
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

[ -d "$target" ] || die "no such directory: $target"
target="$(cd "$target" && pwd)"

if [ ! -f "$target/browser/base/content/browser.xhtml" ]; then
  $dry_run || die "not a Firefox checkout: $target"
  echo "warning: not a Firefox checkout, showing the mapping only: $target"
fi

copy_file() { # <source> <path in checkout>
  echo "  ${1#"$root"/} -> $2"
  $dry_run && return
  mkdir -p "$(dirname "$target/$2")"
  cp "$1" "$target/$2"
}

copy_tree() { # <source dir> <dir in checkout>
  local file
  while IFS= read -r file; do
    copy_file "$file" "$2/${file#"$1"/}"
  done < <(find "$1" -type f ! -name .DS_Store | LC_ALL=C sort)
}

newtab=browser/base/content/sherry/newtab
if [ ! -f "$root/pages/dist/newtab.html" ]; then
  $dry_run || die "pages/dist is not built, run: cd pages && bun install && bun run build"
fi

echo "target: $target"
echo "os:     $os"

# branding/sherry only holds what Sherry changes: names (configure.sh, locales) and
# prefs. The rest (moz.build, icons, installer) starts as a copy of unofficial.
echo "branding:"
unofficial="$target/browser/branding/unofficial"
if [ ! -f "$target/browser/branding/sherry/moz.build" ]; then
  echo "  (checkout) browser/branding/unofficial/ -> browser/branding/sherry/"
  if ! $dry_run; then
    [ -d "$unofficial" ] || die "missing $unofficial"
    mkdir -p "$target/browser/branding/sherry"
    cp -R "$unofficial/." "$target/browser/branding/sherry/"
  fi
fi
copy_tree "$root/branding/sherry" browser/branding/sherry

# policies.json comes with branding/sherry above. The XPI is not in git: it is copied
# only when fetched, and removed first so the checkout never keeps an old one.
echo "uBlock Origin:"
xpi="uBlock0@raymondhill.net.xpi"
extensions=browser/branding/sherry/distribution/extensions
echo "  (checkout) remove $extensions/"
$dry_run || rm -rf "${target:?}/$extensions"
if [ -f "$root/third_party/extensions/$xpi" ]; then
  copy_file "$root/third_party/extensions/$xpi" "$extensions/$xpi"
else
  echo "warning: uBlock Origin is not bundled, new profiles will download it from" \
    "addons.mozilla.org. To bundle it, run: scripts/fetch-ublock.sh" >&2
fi

echo "chrome:"
copy_tree "$root/chrome" browser/base/content/sherry

# newtab.html and its hashed assets. Removed first, or old bundles would pile up.
echo "pages:"
if [ -f "$root/pages/dist/newtab.html" ]; then
  echo "  (checkout) remove $newtab/"
  $dry_run || rm -rf "${target:?}/$newtab"
  copy_file "$root/pages/dist/newtab.html" "$newtab/newtab.html"
  copy_tree "$root/pages/dist/assets" "$newtab/assets"
else
  echo "warning: pages/dist is not built, a real run stops here" >&2
fi

echo "mozconfig:"
copy_file "$root/build/mozconfig.base" mozconfig.base
copy_file "$root/build/mozconfig.$os" mozconfig

if $dry_run; then
  echo "dry run: nothing was written"
else
  echo "done. Apply patches/ next, see patches/README.md"
fi
