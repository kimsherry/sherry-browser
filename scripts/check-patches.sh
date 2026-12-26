#!/usr/bin/env bash
#
# Non-destructively checks that all patches/*.patch files apply cleanly (or are
# already applied) against a Firefox Release checkout. Never mutates the target.
#
#   ./scripts/check-patches.sh [firefox-checkout-dir]
#
# Defaults to .engine/firefox.

set -euo pipefail

usage() {
  echo "Usage: scripts/check-patches.sh [firefox-checkout-dir]"
}

die() {
  echo "error: $*" >&2
  exit 1
}

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target=""

for arg in "$@"; do
  case "$arg" in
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
patch_dir="$root/patches"

[ -d "$target" ] || die "no such directory: $target"
[ -d "$patch_dir" ] || die "no patches directory: $patch_dir"
target="$(cd "$target" && pwd)"

[ -f "$target/browser/base/content/browser.xhtml" ] || die "not a Firefox checkout: $target"
command -v git > /dev/null || die "git not found"

echo "target:  $target"
echo "patches: $patch_dir"
echo

total=0
applied=0
already_applied=0
failed=0

while IFS= read -r patch; do
  [ -n "$patch" ] || continue
  name="$(basename "$patch")"
  total=$((total + 1))

  if err="$(git -C "$target" apply --check "$patch" 2>&1)"; then
    echo "PASS  $name (applies cleanly)"
    applied=$((applied + 1))
  elif git -C "$target" apply --reverse --check "$patch" > /dev/null 2>&1; then
    echo "PASS  $name (already applied)"
    already_applied=$((already_applied + 1))
  else
    echo "FAIL  $name"
    if [ -n "$err" ]; then
      while IFS= read -r line; do
        echo "      $line"
      done <<< "$err"
    fi
    failed=$((failed + 1))
  fi
done < <(find "$patch_dir" -maxdepth 1 -type f -name '*.patch' | LC_ALL=C sort)

passed=$((applied + already_applied))
echo
echo "Summary: $total total, $passed passed ($applied clean, $already_applied already applied), $failed failed"

[ "$total" -gt 0 ] || die "no .patch files found in $patch_dir"
[ "$failed" -eq 0 ] || exit 1
