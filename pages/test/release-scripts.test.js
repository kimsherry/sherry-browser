import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../..");

// CI run 52711269173 failed on Linux/macOS with
// "./scripts/fetch-ublock.sh: Permission denied": the snapshot push that
// landed the QA fixes dropped the executable bit from scripts/*.sh
// (100755 -> 100644 on GitHub). Nothing in CI or in the scripts
// themselves may rely on that bit again.
test("workflow and scripts invoke shell scripts through bash", () => {
  const workflow = readFileSync(path.join(root, ".github/workflows/build.yml"), "utf8");
  expect(workflow).not.toContain("./scripts/");
  expect(workflow).toContain("bash scripts/fetch-ublock.sh");
  expect(workflow).toContain("bash scripts/check-patches.sh");
  expect(workflow).toContain("bash scripts/apply-overlay.sh");
  expect(workflow).toContain("bash scripts/stage-release.sh");
  expect(workflow).toContain("bash scripts/bootstrap-toolchain.sh");

  const overlay = readFileSync(path.join(root, "scripts/apply-overlay.sh"), "utf8");
  expect(overlay).toContain('bash "$root/scripts/fetch-ublock.sh"');
  expect(overlay).not.toMatch(/^\s*"\$root\/scripts\/fetch-ublock\.sh"/m);
});

// Firefox 162 needs the macOS 27.2 SDK. macos-15 (SDK 15.5) failed
// bootstrap (the 27.2 SDK package Firefox pins was withdrawn by Apple and
// returns 403) and the configure gate. The xcode-27 image ships Xcode
// 27.2 but repeatedly could not be acquired, so the job runs on macos-26
// and fetches the Command Line Tools 27.3 SDK itself, verified by SHA-512.
test("macOS job runs on macos-26 with the 27.3 SDK fetched", () => {
  const workflow = readFileSync(path.join(root, ".github/workflows/build.yml"), "utf8");
  expect(workflow).toContain("runner: macos-26");
  expect(workflow).not.toContain("runner: macos-15");
  expect(workflow).toContain("bash scripts/fetch-macos-sdk.sh .engine/firefox");

  const fetch = readFileSync(path.join(root, "scripts/fetch-macos-sdk.sh"), "utf8");
  expect(fetch).toContain("https://swcdn.apple.com/content/downloads/08/36/142-28105-A_F0FG4R1Z8A/");
  expect(fetch).toMatch(/sdk_sha512=[0-9a-f]{128}\n/);
  expect(fetch).toContain('echo "MACOS_SDK_DIR=$out_dir" >> "$GITHUB_ENV"');
});

function stage(files, osName) {
  const dir = mkdtempSync(path.join(tmpdir(), "sherry-stage-"));
  const dist = path.join(dir, "dist");
  const out = path.join(dir, "release-assets");
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dist, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  execFileSync("bash", [path.join(root, "scripts/stage-release.sh"), dist, osName, out], {
    stdio: "pipe",
  });
  return readdirSync(out).sort();
}

test("stage-release: macos dmg and linux tar.xz", () => {
  expect(stage({ "sherry.dmg": "dmg" }, "macos")).toEqual(["SHA256SUMS.txt", "sherry.dmg"]);
  expect(stage({ "sherry.tar.xz": "xz" }, "linux")).toEqual(["SHA256SUMS.txt", "sherry.tar.xz"]);
});

// The v0.2.0 Windows job died here: mach package produced the .zip plus
// a *.xpt_artifacts.zip by-product and no NSIS .exe, so the old
// expected=2 glob count saw 3 entries (one of them unexpanded).
test("stage-release: windows zip without installer, xpt_artifacts excluded", () => {
  const staged = stage(
    {
      "sherry-0.2.0.en-US.win64.zip": "zip",
      "sherry-0.2.0.en-US.win64.xpt_artifacts.zip": "by-product",
    },
    "windows",
  );
  expect(staged).toEqual(["SHA256SUMS.txt", "sherry-0.2.0.en-US.win64.zip"]);
});

test("stage-release: windows installer is staged when present", () => {
  const staged = stage(
    {
      "sherry.zip": "zip",
      "install/sea/Sherry Setup.exe": "exe",
    },
    "windows",
  );
  expect(staged).toEqual(["SHA256SUMS.txt", "Sherry Setup.exe", "sherry.zip"]);
});

test("stage-release: missing package fails", () => {
  expect(() => stage({ "notes.txt": "x" }, "windows")).toThrow();
  expect(() => stage({}, "macos")).toThrow();
});

// The v0.2.0 macOS job died in `mach bootstrap` (pip pyyaml constraint
// conflict in the system-changes path) after the toolchains installed.
// bootstrap-toolchain.sh must retry with --no-system-changes and only
// proceed past a double failure when `mach configure` proves the
// toolchain usable. A fake mach records its invocations.
function bootstrap(machScript, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "sherry-bootstrap-"));
  const firefox = path.join(dir, "firefox");
  mkdirSync(firefox, { recursive: true });
  writeFileSync(path.join(firefox, "mach"), machScript, { mode: 0o755 });
  const log = path.join(dir, "calls.log");
  let status = 0;
  try {
    execFileSync("bash", [path.join(root, "scripts/bootstrap-toolchain.sh"), firefox], {
      stdio: "pipe",
      env: { ...process.env, MODE: "full", CALLS_LOG: log, ...env },
    });
  } catch (e) {
    status = e.status;
  }
  return { status, calls: readFileSync(log, "utf8").trim().split("\n") };
}

const fakeMach = (bootstrapExit, retryExit, configureExit) => `#!/usr/bin/env bash
echo "$* PIP_CONSTRAINT=\${PIP_CONSTRAINT:-unset}" >> "$CALLS_LOG"
case "$*" in
  *--no-system-changes*) exit ${retryExit} ;;
  *bootstrap*) exit ${bootstrapExit} ;;
  *configure*) exit ${configureExit} ;;
esac
`;

test("bootstrap-toolchain: plain success, ambient pip constraint cleared", () => {
  const { status, calls } = bootstrap(fakeMach(0, 0, 0), { PIP_CONSTRAINT: "/tmp/c.txt" });
  expect(status).toBe(0);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toContain('--application-choice=Firefox for Desktop');
  expect(calls[0]).toContain("PIP_CONSTRAINT=unset");
});

test("bootstrap-toolchain: retries with --no-system-changes", () => {
  const { status, calls } = bootstrap(fakeMach(1, 0, 0));
  expect(status).toBe(0);
  expect(calls).toHaveLength(2);
  expect(calls[1]).toContain("--no-system-changes");
});

test("bootstrap-toolchain: configure gate decides after double failure", () => {
  expect(bootstrap(fakeMach(1, 1, 0)).status).toBe(0);
  const failed = bootstrap(fakeMach(1, 1, 1));
  expect(failed.status).toBe(1);
  expect(failed.calls.at(-1)).toContain("configure");
});
