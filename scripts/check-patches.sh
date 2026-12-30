#!/usr/bin/env bash
#
# Non-destructively checks that the patches/*.patch series applies cleanly,
# in order, against a Firefox Release checkout (or is already fully applied).
# Never mutates the target: patches are applied to a throwaway copy of the
# git index with `git apply --cached`, leaving worktree and index untouched.
#
# Checking each patch independently against the same tree does not work: the
# series edits some files (browser/base/jar.mn) in several steps, so later
# patches only apply on top of earlier ones.
#
#   ./scripts/check-patches.sh [firefox-checkout-dir]
#
# Defaults to .engine/firefox. Plain `git apply` is stricter than the
# `--3way` used when building, so a failure here can still build; it means
# the series has drifted from the checkout and should be refreshed.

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
git -C "$target" rev-parse --git-dir > /dev/null 2>&1 || die "not a git checkout: $target"

# A symlinked .patch would be silently skipped by the -type f search
# below, checking a shorter series than the build applies. Refuse it.
while IFS= read -r patch; do
  [ -n "$patch" ] && die "patch is a symlink, refusing to skip it silently: $patch"
done < <(find "$patch_dir" -maxdepth 1 -type l -name '*.patch')

patches=()
while IFS= read -r patch; do
  [ -n "$patch" ] && patches+=("$patch")
done < <(find "$patch_dir" -maxdepth 1 -type f -name '*.patch' | LC_ALL=C sort)
total=${#patches[@]}
[ "$total" -gt 0 ] || die "no .patch files found in $patch_dir"

echo "target:  $target"
echo "patches: $patch_dir ($total)"
echo

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Every path the series touches, so the seeded index can mirror the worktree
# state of exactly those files (applied patches are usually unstaged, and
# patch-created files are untracked).
touched="$tmp/touched"
grep -h '^diff --git ' "${patches[@]}" |
  awk '{ print $3; print $4 }' |
  sed -e 's|^a/||' -e 's|^b/||' |
  LC_ALL=C sort -u > "$touched" ||
  die "could not list the paths the patch series touches"
[ -s "$touched" ] || die "no 'diff --git' headers found in $patch_dir"

real_index="$(git -C "$target" rev-parse --git-path index)"
case "$real_index" in
  /*) ;;
  *) real_index="$target/$real_index" ;;
esac

seed_index() {
  rm -f "$tmp/index"
  if [ -f "$real_index" ]; then
    cp "$real_index" "$tmp/index"
  else
    GIT_INDEX_FILE="$tmp/index" git -C "$target" read-tree HEAD
  fi
  local path
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    GIT_INDEX_FILE="$tmp/index" git -C "$target" add -f -A -- "$path" 2> /dev/null || true
  done < "$touched"
}

# Applies the whole series to the seeded index, in order (or reverse order
# with --reverse). Sets fail_patch/fail_err/fail_at on the first failure.
fail_patch=""
fail_err=""
fail_at=0
try_sequence() { # [--reverse]
  local reverse="${1:-}"
  local ordered=("${patches[@]}")
  if [ -n "$reverse" ]; then
    ordered=()
    local i
    for ((i = total - 1; i >= 0; i--)); do ordered+=("${patches[$i]}"); done
  fi
  seed_index
  local n=0 patch
  for patch in "${ordered[@]}"; do
    n=$((n + 1))
    if ! fail_err="$(GIT_INDEX_FILE="$tmp/index" git -C "$target" apply --cached $reverse "$patch" 2>&1)"; then
      fail_patch="$(basename "$patch")"
      fail_at=$n
      return 1
    fi
  done
  return 0
}

if try_sequence; then
  for patch in "${patches[@]}"; do echo "PASS  $(basename "$patch")"; done
  echo
  echo "Summary: $total total, $total passed (series applies cleanly in order), 0 failed"
  exit 0
fi
forward_patch="$fail_patch"
forward_err="$fail_err"
forward_at="$fail_at"

if try_sequence --reverse; then
  for patch in "${patches[@]}"; do echo "PASS  $(basename "$patch")"; done
  echo
  echo "Summary: $total total, $total passed (series already applied), 0 failed"
  exit 0
fi

echo "FAIL  series neither applies cleanly nor is fully applied"
echo "      forward:  patch $forward_at/$total ($forward_patch) does not apply"
while IFS= read -r line; do echo "        $line"; done <<< "$forward_err"
echo "      reverse:  patch $fail_at/$total from the end ($fail_patch) does not reverse-apply"
while IFS= read -r line; do echo "        $line"; done <<< "$fail_err"
echo
echo "Summary: $total total, 0 passed, 1 failed (partially applied series or drifted checkout)"
exit 1
