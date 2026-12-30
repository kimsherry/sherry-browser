#!/usr/bin/env bash
#
# Renders branding/sherry/assets/sherry-icon.svg into the icon files Firefox
# expects. Only needed after editing the SVG: the output is committed.
#
#   scripts/build-icons.sh [--allow-partial] [--help]
#
# Tools:
#   rsvg-convert  required (brew install librsvg)
#   iconutil      macOS/Xcode, for firefox.icns
#   actool        macOS/Xcode, for Assets.car
#   magick/convert (ImageMagick), for firefox.ico
# A missing optional tool skips only its own output, with a warning: the
# committed file stays as it is. Everything is generated into a staging
# directory first and moved into place only after all rendering succeeds,
# so a failed run never leaves half-updated icons behind.
#
# A partial regeneration exits non-zero: the icons that could be rendered
# are updated, but the set as a whole no longer matches the SVG, and a
# caller (or CI) must not read that as success. Pass --allow-partial to
# accept a partial set deliberately (e.g. PNG/ICO-only on Linux).

set -euo pipefail

usage() {
  echo "Usage: scripts/build-icons.sh [--allow-partial] [--help]"
}

die() {
  echo "error: $*" >&2
  exit 1
}

allow_partial=false
for arg in "$@"; do
  case "$arg" in
    --allow-partial) allow_partial=true ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $arg" ;;
  esac
done

cd "$(dirname "${BASH_SOURCE[0]}")/../branding/sherry"
svg=assets/sherry-icon.svg
[ ! -L "$svg" ] || die "refusing to render from a symlink: $svg"
[ -f "$svg" ] || die "missing $svg"
[ ! -L content ] || die "refusing to write through a symlink: content"

command -v rsvg-convert > /dev/null ||
  die "rsvg-convert not found; install it first (brew install librsvg)"
command -v sed > /dev/null || die "sed not found"

skipped=()
have_iconutil=true
command -v iconutil > /dev/null || have_iconutil=false
$have_iconutil ||
  skipped+=("firefox.icns (iconutil not found; needs macOS with Xcode)")

have_actool=true
command -v actool > /dev/null || have_actool=false
$have_actool ||
  skipped+=("Assets.car (actool not found; needs macOS with Xcode)")

magick=""
if command -v magick > /dev/null; then
  magick=magick
elif command -v convert > /dev/null; then
  magick=convert
else
  skipped+=("firefox.ico (ImageMagick magick/convert not found; brew install imagemagick)")
fi

for note in "${skipped[@]:-}"; do
  [ -n "$note" ] && echo "warning: skipping $note" >&2
done

tmp="$(mktemp -d)"
# Stage inside branding/sherry so the final moves are same-filesystem renames.
stage="$(mktemp -d ./.build-icons.XXXXXX)"
trap 'rm -rf "$tmp" "$stage"' EXIT
mkdir -p "$stage/content"

png() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; } # <svg> <size> <output>

# In-app and Linux icons drop the margin that the macOS icon grid requires.
sed -e 's/width="1024" height="1024" viewBox="0 0 1024 1024"/width="512" height="512" viewBox="92 92 840 840"/' \
  -e '/<!--/d' "$svg" > "$stage/content/about-logo.svg"
# If the SVG header changes shape, the sed above silently does nothing and
# every icon would keep the macOS margin. Fail instead.
grep -q 'viewBox="92 92 840 840"' "$stage/content/about-logo.svg" ||
  die "could not crop the icon margin: $svg no longer starts with" \
    'width="1024" height="1024" viewBox="0 0 1024 1024"'
for size in 16 22 24 32 48 64 128 256; do
  png "$stage/content/about-logo.svg" "$size" "$stage/default$size.png"
done
png "$stage/content/about-logo.svg" 192 "$stage/content/about-logo.png"
png "$stage/content/about-logo.svg" 384 "$stage/content/about-logo@2x.png"

# firefox.ico (Windows) holds the same margin-cropped sizes as the
# committed icon: 16, 24, 32, 48, 64, 128 and 256.
if [ -n "$magick" ]; then
  "$magick" \
    "$stage/default16.png" "$stage/default24.png" "$stage/default32.png" \
    "$stage/default48.png" "$stage/default64.png" "$stage/default128.png" \
    "$stage/default256.png" "$stage/firefox.ico"
fi

# firefox.icns is the CFBundleIconFile. Recent macOS prefers the AppIcon entry in
# Assets.car (CFBundleIconName), so both have to be replaced.
if $have_iconutil || $have_actool; then
  iconset="$tmp/firefox.iconset"
  appicon="$tmp/Assets.xcassets/AppIcon.appiconset"
  mkdir -p "$iconset" "$appicon" "$tmp/out"
  images=""
  for size in 16 32 128 256 512; do
    png "$svg" "$size" "$iconset/icon_${size}x$size.png"
    png "$svg" "$((size * 2))" "$iconset/icon_${size}x$size@2x.png"
    for scale in 1 2; do
      suffix=""
      [ "$scale" = 1 ] || suffix="@2x"
      images+="{\"idiom\":\"mac\",\"size\":\"${size}x$size\",\"scale\":\"${scale}x\",\"filename\":\"icon_${size}x$size$suffix.png\"},"
    done
  done

  if $have_iconutil; then
    iconutil -c icns "$iconset" -o "$stage/firefox.icns"
  fi

  if $have_actool; then
    cp "$iconset"/*.png "$appicon/"
    echo "{\"images\":[${images%,}],\"info\":{\"version\":1,\"author\":\"xcode\"}}" > "$appicon/Contents.json"
    actool "$tmp/Assets.xcassets" --compile "$tmp/out" --platform macosx \
      --minimum-deployment-target 13.0 --app-icon AppIcon \
      --output-partial-info-plist "$tmp/info.plist" --errors --warnings
    cp "$tmp/out/Assets.car" "$stage/Assets.car"
  fi
fi

# All rendering succeeded: move the staged files into place.
mkdir -p content
generated=()
while IFS= read -r file; do
  rel="${file#"$stage"/}"
  mv "$file" "$rel"
  generated+=("$rel")
done < <(find "$stage" -type f | LC_ALL=C sort)
[ "${#generated[@]}" -gt 0 ] || die "no icons were generated"

echo "regenerated:"
for file in "${generated[@]}"; do echo "  $file"; done
if [ "${#skipped[@]}" -gt 0 ]; then
  echo "skipped (committed files left unchanged):" >&2
  for note in "${skipped[@]}"; do echo "  $note" >&2; done
  if $allow_partial; then
    echo "warning: partial icon set accepted via --allow-partial;" \
      "the skipped files no longer match the SVG" >&2
  else
    echo "error: partial icon regeneration; the skipped files above still" \
      "hold the old artwork. Re-run where the missing tools exist" \
      "(macOS with Xcode for .icns/Assets.car), or pass --allow-partial" \
      "to accept this on purpose." >&2
    exit 1
  fi
fi
