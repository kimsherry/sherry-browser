#!/usr/bin/env bash
# Stage release packages flat into release-assets/ with SHA256SUMS.txt.
#
# Usage: bash scripts/stage-release.sh <dist-dir> <macos|linux|windows> [out-dir]
#
# Invoked through bash on purpose: snapshot pushes to GitHub have dropped
# the executable bit from scripts/*.sh before (CI run 52711269173 failed
# with "Permission denied"), so nothing in CI may rely on it.
#
# Windows: `mach package` always produces the .zip; the NSIS installer
# (.exe under dist/install/sea/) is only produced when the installer is
# built explicitly, which this workflow does not do. The zip is therefore
# the required Windows package and an .exe, when present, is staged as a
# bonus. *.xpt_artifacts.zip is a build by-product, never a release asset.
set -euo pipefail

dist="${1:?usage: stage-release.sh <dist-dir> <os> [out-dir]}"
os_name="${2:?usage: stage-release.sh <dist-dir> <os> [out-dir]}"
out="${3:-release-assets}"

shopt -s nullglob
packages=()
case "$os_name" in
  macos)
    packages=("$dist"/*.dmg)
    if [ "${#packages[@]}" -ne 1 ]; then
      echo "expected 1 macos package (.dmg), found ${#packages[@]}: ${packages[*]:-none}" >&2
      exit 1
    fi
    ;;
  linux)
    packages=("$dist"/*.tar.xz)
    if [ "${#packages[@]}" -ne 1 ]; then
      echo "expected 1 linux package (.tar.xz), found ${#packages[@]}: ${packages[*]:-none}" >&2
      exit 1
    fi
    ;;
  windows)
    zips=()
    for zip in "$dist"/*.zip; do
      case "$(basename "$zip")" in
        *.xpt_artifacts.zip) ;; # build by-product, not a release asset
        *) zips+=("$zip") ;;
      esac
    done
    if [ "${#zips[@]}" -ne 1 ]; then
      echo "expected 1 windows package (.zip), found ${#zips[@]}: ${zips[*]:-none}" >&2
      exit 1
    fi
    packages=("${zips[@]}")
    exes=("$dist"/install/sea/*.exe)
    if [ "${#exes[@]}" -gt 1 ]; then
      echo "expected at most 1 windows installer (.exe), found ${#exes[@]}: ${exes[*]}" >&2
      exit 1
    fi
    if [ "${#exes[@]}" -eq 1 ]; then
      packages+=("${exes[@]}")
    else
      echo "::warning::no Windows installer (.exe) under $dist/install/sea; staging the .zip only"
    fi
    ;;
  *)
    echo "unknown os_name: $os_name" >&2
    exit 1
    ;;
esac

hash_file() {
  if command -v sha256sum > /dev/null; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

rm -rf "$out"
mkdir -p "$out"
: > "$out/SHA256SUMS.txt"
for package in "${packages[@]}"; do
  if [ ! -f "$package" ]; then
    echo "release package not found: $package" >&2
    exit 1
  fi
  name="$(basename "$package")"
  if [ -e "$out/$name" ]; then
    echo "duplicate package basename: $name" >&2
    exit 1
  fi
  cp "$package" "$out/$name"
  printf '%s  %s\n' "$(hash_file "$out/$name")" "$name" >> "$out/SHA256SUMS.txt"
done
cat "$out/SHA256SUMS.txt"
# Prove the staged layout verifies the way a downloader will.
if command -v sha256sum > /dev/null; then
  (cd "$out" && sha256sum -c SHA256SUMS.txt)
else
  (cd "$out" && shasum -a 256 -c SHA256SUMS.txt)
fi
