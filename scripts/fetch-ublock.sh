#!/usr/bin/env bash
#
# Downloads Mozilla's signed uBlock Origin XPI into third_party/extensions/, where
# scripts/apply-overlay.sh picks it up. The file is GPL-3.0 and stays out of git.
# Never modify it: any change breaks the signature. See docs/ADBLOCK-BUNDLE.md.
#
#   scripts/fetch-ublock.sh [--latest] [--dry-run]
#
# The pinned version is checked against its SHA-256. --latest takes whatever
# addons.mozilla.org serves now; to update the pin, copy the values it prints.

set -euo pipefail

id="uBlock0@raymondhill.net"
version="1.78.0"
url="https://addons.mozilla.org/firefox/downloads/file/5440433/ublock_origin-1.78.0.xpi"
sha256="47351e2b1a14e7843153a2b8a7dc16d58b9152348abbf81562b631c818d06c2d"

usage() {
  echo "Usage: scripts/fetch-ublock.sh [--latest] [--dry-run]"
}

die() {
  echo "error: $*" >&2
  exit 1
}

dry_run=false
for arg in "$@"; do
  case "$arg" in
    --latest)
      version="latest"
      url="https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"
      sha256=""
      ;;
    --dry-run) dry_run=true ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $arg" ;;
  esac
done

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dest="$root/third_party/extensions/$id.xpi"

echo "version: $version"
echo "url:     $url"
echo "target:  ${dest#"$root"/}"

if $dry_run; then
  echo "sha256:  ${sha256:-not pinned, printed after the download}"
  echo "dry run: nothing was downloaded"
  exit 0
fi

command -v curl > /dev/null || die "curl not found"
command -v python3 > /dev/null || die "python3 not found"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --proto '=https' --retry 3 -o "$tmp/ublock.xpi" "$url" || die "download failed: $url"

# Checks the ZIP, the add-on ID and that signature files exist. Gecko verifies the
# signature itself when it installs the add-on.
python3 -I - "$tmp/ublock.xpi" "$id" "$sha256" << 'PY' || die "not installed: ${dest#"$root"/}"
import hashlib, json, sys, zipfile

path, expected_id, expected_sha = sys.argv[1:]
with open(path, "rb") as f:
    sha = hashlib.sha256(f.read()).hexdigest()
if expected_sha and sha != expected_sha:
    sys.exit(f"error: SHA-256 mismatch\n  expected {expected_sha}\n  got      {sha}")
try:
    with zipfile.ZipFile(path) as xpi:
        if xpi.testzip():
            sys.exit("error: corrupt XPI")
        names = xpi.namelist()
        manifest = json.loads(xpi.read("manifest.json"))
except (zipfile.BadZipFile, KeyError, ValueError) as e:
    sys.exit(f"error: not a valid XPI with a manifest.json: {e}")
if not isinstance(manifest, dict):
    sys.exit("error: manifest.json is not an object")
settings = manifest.get("browser_specific_settings") or manifest.get("applications") or {}
if not isinstance(settings, dict):
    sys.exit("error: invalid browser_specific_settings in manifest.json")
gecko = settings.get("gecko") or {}
if not isinstance(gecko, dict):
    sys.exit("error: invalid gecko settings in manifest.json")
found = gecko.get("id")
if found != expected_id:
    sys.exit(f"error: unexpected add-on ID {found!r}, wanted {expected_id!r}")
if "META-INF/mozilla.rsa" not in names:
    sys.exit("error: the XPI is not signed by Mozilla")
print(f"fetched: {manifest.get('name', '?')} {manifest.get('version', '?')}")
print(f"sha256:  {sha}")
PY

mkdir -p "$(dirname "$dest")"
mv "$tmp/ublock.xpi" "$dest"
