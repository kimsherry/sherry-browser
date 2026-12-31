#!/usr/bin/env bash
#
# Fetches the macOS 27.3 SDK from Apple and prints/exports its path as
# MACOS_SDK_DIR, which Firefox's configure reads as --with-macos-sdk.
#
# Usage: bash scripts/fetch-macos-sdk.sh [firefox_dir] [out_dir]
#   firefox_dir  Firefox checkout (default .engine/firefox)
#   out_dir      where the SDK is unpacked
#                (default $HOME/.mozbuild/macos-sdk/MacOSX27.3.sdk)
#
# Why: Firefox 162 pins the SDK of Apple's Command Line Tools 27.2
# (product 142-50405) in taskcluster/kinds/toolchain/macos-sdk.yml, and
# `mach bootstrap` downloads it from that pin. Apple withdrew that package
# around 2026-12-17, so the download now returns HTTP 403. The xcode-27
# runner (which ships Xcode 27.2 and avoids the download) repeatedly could
# not be acquired, so the macOS job runs on macos-26, whose newest SDK is
# 26.5, below Firefox 162's 27.2 minimum. This script takes the same SDK
# package of the successor, Command Line Tools 27.3 (product 142-28105),
# verifies its SHA-512 and unpacks it with Firefox's own unpack-sdk.py.
# configure accepts any SDK at or above its minimum.
#
# The override applies only while Firefox still pins the withdrawn 27.2
# package. If a Firefox update changes that pin, this script stops with an
# error so the override is removed instead of silently shipping 27.3.
#
# The SDK is never stored outside the job: Apple's licence does not allow
# redistribution.

set -euo pipefail

firefox_dir="${1:-.engine/firefox}"
out_dir="${2:-$HOME/.mozbuild/macos-sdk/MacOSX27.3.sdk}"

# Firefox 162's pin (Command Line Tools 27.2, withdrawn by Apple).
withdrawn_sha512=b070a3381fc960addbd3043e3871acf42be5373f34ead26f4f2b0e440707248a7da963a7b734e226d491f6feb8dea68ad090de514e090b05c888e427eb0d1e5f

# Replacement: Command Line Tools 27.3 (product 142-28105), 72,008,211 bytes.
sdk_url=https://swcdn.apple.com/content/downloads/08/36/142-28105-A_F0FG4R1Z8A/izhlhjech0hbdntjjczgxtbxekul3hbw4l/CLTools_macOSNMOS_SDK.pkg
sdk_sha512=7f35eb3f73b74a8ec729568a4df39e68d7d917da2be21c96c518308c7da9cf3cc10dc20160b00558462423a5040fcac66988b0457c05aaa101df700d45390998
sdk_size=72008211
sdk_prefix=Library/Developer/CommandLineTools/SDKs/MacOSX27.3.sdk

sdk_yml="$firefox_dir/taskcluster/kinds/toolchain/macos-sdk.yml"
unpack_py="$firefox_dir/taskcluster/scripts/misc/unpack-sdk.py"

for f in "$sdk_yml" "$unpack_py"; do
  [ -f "$f" ] || { echo "fetch-macos-sdk: missing $f" >&2; exit 1; }
done

if ! grep -q "$withdrawn_sha512" "$sdk_yml"; then
  echo "::error::fetch-macos-sdk: Firefox no longer pins the withdrawn" \
    "Command Line Tools 27.2 SDK package. Remove the 27.3 override" \
    "(scripts/fetch-macos-sdk.sh and its workflow step) and let mach" \
    "bootstrap fetch Firefox's own pin." >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pkg="$work/sdk.pkg"

sha512_of() {
  if command -v sha512sum > /dev/null; then
    sha512sum "$1" | cut -d' ' -f1
  else
    shasum -a 512 "$1" | cut -d' ' -f1
  fi
}

# HTTPS only, no redirects: every byte must come from swcdn.apple.com.
# The SHA-512 of the whole file decides; a wrong file is fetched again.
ok=
for attempt in 1 2 3 4 5; do
  rm -f "$pkg"
  if curl --fail --silent --show-error --location --max-redirs 0 \
      --proto '=https' --retry 3 --retry-all-errors --retry-delay 10 \
      --connect-timeout 30 --max-time 900 \
      -o "$pkg" "$sdk_url"; then
    size="$(wc -c < "$pkg" | tr -d ' ')"
    digest="$(sha512_of "$pkg")"
    if [ "$digest" = "$sdk_sha512" ]; then
      ok=1
      break
    fi
    echo "fetch-macos-sdk: attempt $attempt: got $size bytes" \
      "(expected $sdk_size), SHA-512 $digest does not match" >&2
  else
    echo "fetch-macos-sdk: attempt $attempt: download failed" >&2
  fi
  sleep $((attempt * 15))
done
if [ -z "$ok" ]; then
  echo "error: could not download the macOS 27.3 SDK package with the" \
    "pinned SHA-512 from $sdk_url" >&2
  exit 1
fi
echo "fetch-macos-sdk: downloaded $sdk_size bytes, SHA-512 verified"

# Firefox's own unpacker (unxar + pbzx + cpio). It re-checks the SHA-512.
# MOZ_AUTOMATION would make it ignore the URL and use Mozilla's internal
# tooltool mirror, so it is unset.
rm -rf "$out_dir"
mkdir -p "$out_dir"
env -u MOZ_AUTOMATION PYTHONPATH="$firefox_dir/python/mozbuild" \
  python3 "$unpack_py" "file://$pkg" "$sdk_sha512" "$sdk_prefix" "$out_dir"

settings="$out_dir/SDKSettings.plist"
[ -f "$settings" ] || {
  echo "error: no SDKSettings.plist in $out_dir; unpack failed" >&2
  exit 1
}
version="$(python3 -c 'import plistlib,sys; print(plistlib.load(open(sys.argv[1],"rb"))["Version"])' "$settings")"
echo "fetch-macos-sdk: macOS SDK $version unpacked into $out_dir"
case "$version" in
  27.[2-9]*|27.[1-9][0-9]*|2[8-9].*|[3-9][0-9].*) ;;
  *) echo "error: SDK version $version is below Firefox 162's 27.2" >&2; exit 1 ;;
esac

# configure reads MACOS_SDK_DIR as --with-macos-sdk; with it set, mach
# bootstrap and configure skip the withdrawn 27.2 download entirely.
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "MACOS_SDK_DIR=$out_dir" >> "$GITHUB_ENV"
  echo "fetch-macos-sdk: exported MACOS_SDK_DIR for later steps"
else
  echo "MACOS_SDK_DIR=$out_dir"
fi
