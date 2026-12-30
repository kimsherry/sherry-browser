import { expect, test } from "bun:test";
import { torSyncAction } from "../../chrome/scripts/sherry-prefs.mjs";

test("Tor never turned on: leave the user's proxy/WebRTC prefs alone", () => {
  expect(torSyncAction({ enabled: false, active: false, hasSaved: false })).toBe("noop");
});

test("turning Tor on saves user values first, then applies", () => {
  expect(torSyncAction({ enabled: true, active: false, hasSaved: false })).toBe("enable");
  // Restart with Tor left on (or applied before the active marker existed):
  // saved values exist and must not be overwritten with Tor's own values.
  expect(torSyncAction({ enabled: true, active: false, hasSaved: true })).toBe("enable");
});

test("Tor already applied: re-assert without re-saving", () => {
  expect(torSyncAction({ enabled: true, active: true, hasSaved: true })).toBe("enforce");
  expect(torSyncAction({ enabled: true, active: true, hasSaved: false })).toBe("enforce");
});

test("turning Tor off restores only when it was actually applied", () => {
  expect(torSyncAction({ enabled: false, active: true, hasSaved: true })).toBe("restore");
  expect(torSyncAction({ enabled: false, active: true, hasSaved: false })).toBe("restore");
  // Turned off while the browser was closed: saved values are still there.
  expect(torSyncAction({ enabled: false, active: false, hasSaved: true })).toBe("restore");
});

test("non-boolean inputs never read as Tor on or applied", () => {
  expect(torSyncAction({ enabled: "false", active: false, hasSaved: false })).toBe("noop");
  expect(torSyncAction({ enabled: 1, active: false, hasSaved: false })).toBe("noop");
  expect(torSyncAction({ enabled: false, active: "true", hasSaved: false })).toBe("noop");
});
