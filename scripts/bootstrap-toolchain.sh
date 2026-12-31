#!/usr/bin/env bash
#
# Runs `mach bootstrap` in the Firefox checkout ($1, default .engine/firefox)
# for the build mode in $MODE (full | artifact).
#
# Why not call mach directly from the workflow: the v0.2.0 macOS release
# job died in this step (run 52739199337) even though clang/sccache, Rust
# and Node had installed. The log shows a pip constraint conflict
# (pyyaml==6.0.3 vs constraint pyyaml==6.0.5, "Could not install pyyaml...
# Continuing") and an HTTP 403 earlier, then exit 1 after PATH updates.
# That is the macOS "system changes" path (Homebrew/pip into the system
# Python) failing, not the toolchain install itself; Linux and Windows
# passed the same step.
#
# Strategy, in order:
#   1. Drop any ambient pip constraint/requirements env vars. A runner
#      image constraint file must not fight the versions mach pins for
#      its own virtualenv.
#   2. Plain bootstrap. On success, done.
#   3. Retry once with --no-system-changes, which installs the pinned
#      toolchains into ~/.mozbuild and skips Homebrew/system packages.
#   4. If that also fails, do not blindly continue: gate on the build
#      actually being configurable. `mach configure` exercises the
#      compiler, Rust, Node and SDK detection against the real
#      mozconfig; if it succeeds the toolchain is sufficient and the
#      build may proceed (with a loud warning), otherwise fail here
#      with a clear message instead of mid-build.

set -uo pipefail

firefox_dir="${1:-.engine/firefox}"
mode="${MODE:-artifact}"

if [ "$mode" = "full" ]; then
  choice="Firefox for Desktop"
else
  choice="Firefox for Desktop Artifact Mode"
fi

# Firefox 162 requires the macOS 27.2 SDK or newer. On the old
# macos-15 runner the system SDK was 15.5 and mach bootstrap's Mozilla
# SDK artifact download returned HTTP 403, so both bootstrap attempts
# and the configure gate failed. Print the selected SDK up front so a
# too-old runner/Xcode is obvious from the log, not buried in it.
#
# When MACOS_SDK_DIR is set (scripts/fetch-macos-sdk.sh), configure uses
# that SDK instead of the system one, so report its version instead.
if [ "$(uname -s)" = "Darwin" ] && [ -n "${MACOS_SDK_DIR:-}" ]; then
  sdk_version="$(python3 -c 'import plistlib,sys; print(plistlib.load(open(sys.argv[1],"rb"))["Version"])' \
    "$MACOS_SDK_DIR/SDKSettings.plist" 2>/dev/null || echo unknown)"
  echo "bootstrap: macOS SDK $sdk_version from MACOS_SDK_DIR=$MACOS_SDK_DIR" \
    "(Firefox 162 needs >= 27.2)"
  case "$sdk_version" in
    2[8-9].*|[3-9][0-9].*|27.[2-9]*|27.[1-9][0-9]*) ;;
    *) echo "::warning::macOS SDK $sdk_version in MACOS_SDK_DIR is older than 27.2" ;;
  esac
elif [ "$(uname -s)" = "Darwin" ] && command -v xcrun > /dev/null; then
  sdk_version="$(xcrun --sdk macosx --show-sdk-version 2>/dev/null || echo unknown)"
  echo "bootstrap: macOS SDK $sdk_version (Firefox 162 needs >= 27.2)"
  case "$sdk_version" in
    2[8-9].*|[3-9][0-9].*|27.[2-9]*|27.[1-9][0-9]*) ;;
    *) echo "::warning::macOS SDK $sdk_version is older than 27.2;" \
      "select a newer Xcode (xcode-select) or runner image" ;;
  esac
fi

cd "$firefox_dir" || {
  echo "error: Firefox checkout not found: $firefox_dir" >&2
  exit 1
}

# Ambient pip constraints (runner image or caller env) apply to every pip
# invocation mach spawns, including its pinned virtualenv installs.
for var in PIP_CONSTRAINT PIP_REQUIREMENT; do
  if [ -n "${!var:-}" ]; then
    echo "bootstrap: unsetting ambient $var (${!var}) so mach's pinned" \
      "Python packages are not fought by an external constraint"
    unset "$var"
  fi
done

bootstrap() {
  ./mach --no-interactive bootstrap --application-choice="$choice" "$@"
}

if bootstrap; then
  echo "bootstrap: ok"
  exit 0
fi

echo "::warning::mach bootstrap failed; retrying with --no-system-changes" \
  "(toolchains into ~/.mozbuild, no Homebrew/system packages)"
if bootstrap --no-system-changes; then
  echo "bootstrap: ok (--no-system-changes)"
  exit 0
fi

echo "::warning::mach bootstrap failed twice; verifying the toolchain" \
  "is sufficient by running mach configure as a gate"
if ./mach configure; then
  echo "::warning::bootstrap reported failure but mach configure" \
    "succeeded; proceeding to build with the installed toolchain"
  exit 0
fi

echo "error: mach bootstrap failed and mach configure does not pass;" \
  "the toolchain is not usable, refusing to start the build." \
  "On macOS check the SDK version printed above: Firefox 162 needs" \
  ">= 27.2, and the Mozilla SDK download may 403, so the runner" \
  "image/Xcode selection must provide it." >&2
exit 1
