import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../..");

// The bundled XPI in distribution/extensions/ does not install itself:
// policies.json is what force-installs uBlock Origin, and its install_url
// must stay pinned to the same version scripts/fetch-ublock.sh verifies.
test("policies.json force-installs the pinned uBlock Origin", () => {
  const policies = JSON.parse(
    readFileSync(path.join(root, "branding/sherry/distribution/policies.json"), "utf8"),
  );
  const fetchScript = readFileSync(path.join(root, "scripts/fetch-ublock.sh"), "utf8");
  const id = fetchScript.match(/^id="([^"]+)"/m)?.[1];
  const url = fetchScript.match(/^url="([^"]+)"/m)?.[1];
  expect(id).toBeTruthy();
  expect(url).toBeTruthy();

  const settings = policies.policies?.ExtensionSettings?.[id];
  expect(settings?.installation_mode).toBe("force_installed");
  expect(settings?.install_url).toBe(url);
});

test("moz.build copies policies.json into distribution/", () => {
  const mozBuild = readFileSync(path.join(root, "branding/sherry/moz.build"), "utf8");
  expect(mozBuild).toContain("distribution/policies.json");
});
