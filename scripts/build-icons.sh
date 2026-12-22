#!/usr/bin/env bash
#
# Renders branding/sherry/assets/sherry-icon.svg into the icon files Firefox
# expects. Only needed after editing the SVG: the output is committed.
# Needs macOS with Xcode (iconutil, actool) and rsvg-convert (brew install librsvg).

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../branding/sherry"
svg=assets/sherry-icon.svg
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

png() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; } # <svg> <size> <output>

# In-app and Linux icons drop the margin that the macOS icon grid requires.
mkdir -p content
sed -e 's/width="1024" height="1024" viewBox="0 0 1024 1024"/width="512" height="512" viewBox="92 92 840 840"/' \
  -e '/<!--/d' "$svg" > content/about-logo.svg
for size in 16 22 24 32 48 64 128 256; do
  png content/about-logo.svg "$size" "default$size.png"
done
png content/about-logo.svg 192 content/about-logo.png
png content/about-logo.svg 384 content/about-logo@2x.png

# firefox.icns is the CFBundleIconFile. Recent macOS prefers the AppIcon entry in
# Assets.car (CFBundleIconName), so both have to be replaced.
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
iconutil -c icns "$iconset" -o firefox.icns

cp "$iconset"/*.png "$appicon/"
echo "{\"images\":[${images%,}],\"info\":{\"version\":1,\"author\":\"xcode\"}}" > "$appicon/Contents.json"
actool "$tmp/Assets.xcassets" --compile "$tmp/out" --platform macosx \
  --minimum-deployment-target 13.0 --app-icon AppIcon \
  --output-partial-info-plist "$tmp/info.plist" --errors --warnings
cp "$tmp/out/Assets.car" Assets.car
