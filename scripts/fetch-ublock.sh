#!/usr/bin/env bash
#
# Downloads Mozilla's signed uBlock Origin XPI into third_party/extensions/, where
# scripts/apply-overlay.sh picks it up. The file is GPL-3.0 and stays out of git.
# Never modify it: any change breaks the signature. See docs/ADBLOCK-BUNDLE.md.
#
#   scripts/fetch-ublock.sh [--latest] [--dry-run]
#   scripts/fetch-ublock.sh --verify-file PATH
#
# The pinned version is checked against its SHA-256. --latest takes whatever
# addons.mozilla.org serves now, so it cannot be hash-pinned in advance; it
# still has to pass the ID, signature-manifest digest-chain and
# no-downgrade checks below, it refuses to run in CI without an explicit
# SHERRY_ALLOW_UNPINNED_UBLOCK=1, and the SHA-256 it prints is what a new
# pin should record. --verify-file re-runs the structural checks on an
# already-downloaded XPI without downloading (apply-overlay.sh uses it, so
# a corrupted or swapped file is caught before it is bundled). The Mozilla
# certificate chain itself is verified by Gecko on install, not here.
# See docs/ADBLOCK-BUNDLE.md.

set -euo pipefail

id="uBlock0@raymondhill.net"
version="1.78.0"
url="https://addons.mozilla.org/firefox/downloads/file/5440433/ublock_origin-1.78.0.xpi"
sha256="47351e2b1a14e7843153a2b8a7dc16d58b9152348abbf81562b631c818d06c2d"

usage() {
  echo "Usage: scripts/fetch-ublock.sh [--latest] [--dry-run]"
  echo "       scripts/fetch-ublock.sh --verify-file PATH"
}

die() {
  echo "error: $*" >&2
  exit 1
}

pinned_version="$version"
pinned_sha256="$sha256"
dry_run=false
latest=false
verify_file=""
while [ $# -gt 0 ]; do
  case "$1" in
    --latest)
      latest=true
      version="latest"
      url="https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"
      sha256=""
      ;;
    --dry-run) dry_run=true ;;
    --verify-file)
      [ $# -ge 2 ] || die "--verify-file needs a path"
      [ -z "$verify_file" ] || die "--verify-file given more than once"
      verify_file="$2"
      shift
      ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
  shift
done
if [ -n "$verify_file" ] && { $latest || $dry_run; }; then
  die "--verify-file cannot be combined with --latest or --dry-run"
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dest="$root/third_party/extensions/$id.xpi"

# Structural verification shared by the download path and --verify-file:
# ZIP integrity, add-on ID, version (exact when pinned, no downgrade below
# the pin for --latest), Mozilla signature files present, and the signed
# manifest digest chain (mozilla.sf -> manifest.mf -> every file). The
# digest chain means a file swapped after signing no longer verifies,
# even though the certificate chain itself is Gecko's job on install.
verify_xpi() { # <path> <expected sha256 or ""> <expected version or ""> <min version or "">
  command -v python3 > /dev/null || die "python3 not found"
  python3 -I - "$1" "$id" "$2" "$3" "$4" "$pinned_sha256" << 'PY'
import base64, hashlib, json, re, sys, zipfile

path, expected_id, expected_sha, expected_version, min_version, pinned_sha = sys.argv[1:]
with open(path, "rb") as f:
    sha = hashlib.sha256(f.read()).hexdigest()
if expected_sha and sha != expected_sha:
    sys.exit(f"error: SHA-256 mismatch\n  expected {expected_sha}\n  got      {sha}")
try:
    with zipfile.ZipFile(path) as xpi:
        if xpi.testzip():
            sys.exit("error: corrupt XPI")
        names = xpi.namelist()
        if len(names) != len(set(names)):
            sys.exit("error: XPI contains duplicate entries")
        sizes = {info.filename: info.file_size for info in xpi.infolist()}
        manifest = json.loads(xpi.read("manifest.json"))
        signature_files = {
            name: xpi.read(name)
            for name in (
                "META-INF/mozilla.rsa",
                "META-INF/mozilla.sf",
                "META-INF/manifest.mf",
            )
        }
        contents = {name: xpi.read(name) for name in names if not name.endswith("/")}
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
found_version = manifest.get("version")
if not isinstance(found_version, str) or not found_version:
    sys.exit("error: manifest.json has no version")
if expected_version and found_version != expected_version:
    sys.exit(
        f"error: unexpected version {found_version!r}, wanted {expected_version!r}"
    )


def version_key(version):
    match = re.match(r"\d+(?:\.\d+)*", version)
    return tuple(int(part) for part in match.group(0).split(".")) if match else ()


if min_version and version_key(found_version) < version_key(min_version):
    sys.exit(
        f"error: version {found_version!r} is older than the pinned "
        f"{min_version!r}; refusing a downgrade"
    )
for name, data in signature_files.items():
    if not data:
        sys.exit(f"error: the XPI is not signed by Mozilla (empty {name})")


def parse_jar_manifest(data, label):
    # Sections separated by blank lines; long lines wrap with a leading
    # space on the continuation line. Returns (header attrs, [sections]).
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        sys.exit(f"error: {label} is not UTF-8")
    text = text.replace("\r\n", "\n").replace("\n ", "")
    sections = []
    for block in text.split("\n\n"):
        attrs = {}
        for line in block.split("\n"):
            if ": " in line:
                key, value = line.split(": ", 1)
                attrs[key] = value.strip()
        if attrs:
            sections.append(attrs)
    if not sections:
        sys.exit(f"error: {label} has no sections")
    return sections[0], sections[1:]


sf_header, _ = parse_jar_manifest(signature_files["META-INF/mozilla.sf"], "mozilla.sf")
mf_bytes = signature_files["META-INF/manifest.mf"]
mf_digest = base64.b64encode(hashlib.sha256(mf_bytes).digest()).decode()
if sf_header.get("SHA256-Digest-Manifest") != mf_digest:
    sys.exit("error: mozilla.sf does not match manifest.mf (digest chain broken)")
_, mf_sections = parse_jar_manifest(mf_bytes, "manifest.mf")
listed = {}
for section in mf_sections:
    name = section.get("Name")
    digest = section.get("SHA256-Digest")
    if not name or not digest:
        sys.exit("error: manifest.mf section without Name/SHA256-Digest")
    if name in listed:
        sys.exit(f"error: manifest.mf lists {name!r} twice")
    listed[name] = digest
unsigned = {"META-INF/manifest.mf", "META-INF/mozilla.sf", "META-INF/mozilla.rsa"}
for name in contents:
    if name not in unsigned and name not in listed:
        sys.exit(f"error: {name!r} is not covered by the signed manifest")
for name, digest in listed.items():
    if name not in contents:
        sys.exit(f"error: signed manifest lists missing file {name!r}")
    actual = base64.b64encode(hashlib.sha256(contents[name]).digest()).decode()
    if actual != digest:
        sys.exit(f"error: {name!r} does not match its signed digest")
print(f"verified: {manifest.get('name', '?')} {found_version} ({expected_id})")
print(f"sha256:  {sha}")
if sha == pinned_sha:
    print("pin:     matches the pinned SHA-256")
else:
    print("pin:     does NOT match the pinned SHA-256 (unpinned build)")
PY
}

if [ -n "$verify_file" ]; then
  [ ! -L "$verify_file" ] || die "refusing to verify a symlink: $verify_file"
  [ -f "$verify_file" ] || die "no such file: $verify_file"
  verify_xpi "$verify_file" "" "" "" || die "verification failed: $verify_file"
  exit 0
fi

echo "version: $version"
echo "url:     $url"
echo "target:  ${dest#"$root"/}"
if $latest; then
  echo "warning: --latest is not hash-pinned; the add-on ID, signed-manifest" \
    "digest chain and no-downgrade checks still run, and Gecko verifies" \
    "the signature itself on install. Pin the printed SHA-256 for" \
    "reproducible builds." >&2
fi

if $dry_run; then
  echo "sha256:  ${sha256:-not pinned, printed after the download}"
  echo "dry run: nothing was downloaded"
  exit 0
fi

# A release build must never silently bundle whatever AMO serves today.
if $latest && [ -n "${CI:-}" ] && [ "${SHERRY_ALLOW_UNPINNED_UBLOCK:-}" != "1" ]; then
  die "--latest in CI needs SHERRY_ALLOW_UNPINNED_UBLOCK=1; pin the version instead"
fi

command -v curl > /dev/null || die "curl not found"
command -v python3 > /dev/null || die "python3 not found"

# Refuse to write through a symlink: the destination is inside the repo,
# and a planted link could redirect the XPI anywhere.
for path in "$root/third_party" "$root/third_party/extensions" "$dest"; do
  [ ! -L "$path" ] || die "refusing to write through a symlink: $path"
done
[ ! -d "$dest" ] || die "destination is a directory: $dest"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Bounded download: the XPI is a few MB, so a stalled or oversized response
# fails instead of hanging CI or filling the disk. --max-filesize needs a
# Content-Length to act on, so the size is checked again after downloading.
# Redirects must stay on https and land back on addons.mozilla.org.
max_bytes=33554432 # 32 MiB
effective_url="$(curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 \
  --connect-timeout 15 --max-time 180 --max-filesize "$max_bytes" \
  -w '%{url_effective}' -o "$tmp/ublock.xpi" "$url")" ||
  die "download failed: $url"
case "$effective_url" in
  https://addons.mozilla.org/*) ;;
  *) die "download redirected off addons.mozilla.org: $effective_url" ;;
esac
size="$(wc -c <"$tmp/ublock.xpi" | tr -d ' ')"
[ "$size" -le "$max_bytes" ] ||
  die "downloaded XPI is $size bytes, over the $max_bytes byte limit"

expected_version="$version"
min_version=""
if $latest; then
  expected_version=""
  min_version="$pinned_version"
fi
verify_xpi "$tmp/ublock.xpi" "$sha256" "$expected_version" "$min_version" ||
  die "not installed: ${dest#"$root"/}"

mkdir -p "$(dirname "$dest")"
mv "$tmp/ublock.xpi" "$dest"
echo "installed: ${dest#"$root"/}"
if $latest; then
  echo "note: this build is not reproducible until the version and SHA-256" \
    "above are pinned in scripts/fetch-ublock.sh and" \
    "branding/sherry/distribution/policies.json (docs/ADBLOCK-BUNDLE.md)." >&2
fi
