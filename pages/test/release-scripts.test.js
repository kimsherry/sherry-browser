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

  const overlay = readFileSync(path.join(root, "scripts/apply-overlay.sh"), "utf8");
  expect(overlay).toContain('bash "$root/scripts/fetch-ublock.sh"');
  expect(overlay).not.toMatch(/^\s*"\$root\/scripts\/fetch-ublock\.sh"/m);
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
