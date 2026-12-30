import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../..");
const css = readFileSync(path.join(root, "pages/src/styles.css"), "utf8");
const app = readFileSync(path.join(root, "pages/src/App.jsx"), "utf8");

// The layout switch used to unmount one strip and mount the other, so the
// body teleported while the incoming strip faded. These pin the slot
// mechanism that pushes the body instead; the frame-by-frame behaviour is
// verified in a browser, this only keeps the pieces from being removed
// independently.
test("both tab strips stay mounted inside animated slots", () => {
  expect(app).toContain('className="tab-strip-slot"');
  expect(app).toContain('className="sidebar-slot"');
  expect(app).not.toContain('prefs.tabLayout === "horizontal" &&');
  expect(app).not.toContain('prefs.tabLayout === "vertical" &&');
  // The hidden strip is out of tab order and the accessibility tree
  expect(app).toContain('inert={prefs.tabLayout !== "horizontal"}');
  expect(app).toContain('inert={prefs.tabLayout !== "vertical"}');
});

test("slot size and strip fade share the 180ms switch", () => {
  expect(css).toMatch(/\.tab-strip-slot \{[^}]*transition:[^}]*height 180ms/);
  expect(css).toMatch(/\.sidebar-slot \{[^}]*transition: width 180ms/);
  expect(css).toMatch(
    /\.browser-window\[data-tab-layout="vertical"\] \.sidebar-slot \{\s*width: calc\(var\(--sidebar-panel-width\) \+ var\(--sidebar-inset\)\);/,
  );
  // Neither strip takes clicks while the slots move
  expect(css).toMatch(
    /\.browser-window\[data-layout-transitioning\] :is\(\.tab-strip, \.sidebar\) \{\s*pointer-events: none;/,
  );
});

test("narrow windows get an icon-only sidebar rail", () => {
  const narrow = css.slice(css.indexOf("@media (max-width: 400px)"));
  expect(narrow).toContain("--sidebar-panel-width: 56px;");
  expect(narrow).toMatch(/\.sidebar :is\(\.sidebar-label, \.tab-title, \.sidebar-new-tab-label\)/);
});

test("tab focus is handed across the switch", () => {
  expect(app).toContain("layoutFocusRef");
  expect(app).toContain("data-tab-id={tab.id}");
});
