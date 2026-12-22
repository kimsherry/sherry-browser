# Ad Blocking: Built-in, Bundled or Embedded

Evaluation for Stage 2 of the roadmap in [PRIVACY-AND-PERFORMANCE.md](PRIVACY-AND-PERFORMANCE.md).
Engine behavior was read from the `FIREFOX_162_0_2_RELEASE` source. Nothing here is
bundled yet, and no memory or speed numbers have been measured.

**Recommendation:** keep ETP Strict on, and bundle the signed uBlock Origin XPI (2a) as
an add-on the user can remove. Do not embed our own `adblock-rust` (2b): Gecko already
carries a fork of it.

| | Stage 1: ETP Strict | Stage 2a: uBlock Origin XPI | Stage 2b: adblock-rust |
| :--- | :--- | :--- | :--- |
| Status | Active | Recommended next | Not recommended |
| Blocks | Known trackers | Ads and trackers, requests and page elements | Requests; page elements need extra work |
| Ads served by the site itself | No | Often, through cosmetic filters and scriptlets | Not without our own scriptlet layer |
| Artifact builds | Yes | Yes | No, needs full C++/Rust builds |
| Filter updates | Mozilla | uBlock Origin and its lists | Ours to build and host |
| Upkeep | One small patch | Refresh the XPI per release | Engine patches rebased every release |
| License | MPL-2.0 | GPL-3.0, separate work | MPL-2.0, lists licensed separately |

## Stage 1: ETP Strict (active)

Set by `branding/sherry/pref/firefox-branding.js` and `patches/0003-default-etp-strict.patch`.
It is a tracker blocker, not an ad blocker: ads that do not come from a listed tracker
still show. It stays on in every option below.

## Stage 2a: bundle the signed uBlock Origin XPI

There are two ways to ship it, and they do not need each other.

**Distribution add-on (preferred).** Put the file in the packaged app, named after the
add-on ID:

```text
macOS          Sherry.app/Contents/Resources/distribution/extensions/uBlock0@raymondhill.net.xpi
Windows/Linux  <install dir>/distribution/extensions/uBlock0@raymondhill.net.xpi
```

Gecko copies it into the profile on first start. It works offline, does not come back
after the user removes it, and a newer bundled version upgrades an older installed one.

**Enterprise policy.** `distribution/policies.json`:

```json
{
  "policies": {
    "ExtensionSettings": {
      "uBlock0@raymondhill.net": {
        "installation_mode": "normal_installed",
        "install_url": "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"
      }
    }
  }
}
```

This keeps the XPI out of our package, but needs the network on first start and makes
Firefox report that it is managed by an organization. `force_installed` would also stop
users from removing it. Better suited to managed deployments than to a consumer browser.

**Signing.** Release builds require signed add-ons (`MOZ_REQUIRE_SIGNING`), and that
includes distribution add-ons. Ship Mozilla's signed file byte for byte: changing
anything inside, even default settings, breaks the signature.

**Licensing** (not legal advice). uBlock Origin is GPL-3.0; Sherry's Firefox code is
MPL-2.0. An unmodified XPI shipped next to the browser is generally treated as mere
aggregation, so MPL code is unaffected. We still have to:

- include the GPL-3.0 text and copyright notices, and list it under third-party licenses
- provide the source for the exact version shipped, best by mirroring its tag
- not copy uBlock Origin code into Sherry's own files
- check the licenses of the bundled filter lists, and not imply endorsement by the project

## Stage 2b: embed adblock-rust

Gecko 162 already has this engine: `toolkit/components/content-classifier/etp_engine` is
Mozilla's fork of brave/adblock-rust 0.12.1 and reads Adblock Plus / uBlock Origin
filter syntax. It is off by default (`privacy.trackingprotection.content.protection.enabled`),
and its lists come from Mozilla's Remote Settings. The pref that loads lists from custom
URLs is test-only and marked "should not be enabled by the build".

Adding a second copy would mean:

- our own hooks in the network stack, rebased on every Firefox release
- our own list hosting, updates, and per-site exceptions with UI
- our own cosmetic filtering and scriptlets, which the most stubborn ads require
- giving up artifact builds for this work, and owning fixes for site breakage

If native blocking becomes a goal, start from the content classifier and watch what
Mozilla enables upstream.

## Next steps for 2a

1. Pin a version and SHA-256 in the repo. Fetch and verify the XPI while packaging; do
   not commit the binary.
2. Copy it to `distribution/extensions/` in the packaged app, with the license files.
3. On a new profile, check that it is enabled without a prompt
   (`extensions.autoDisableScopes` is `15`), updates from addons.mozilla.org, and stays
   gone after removal.
4. Compare memory and page load with and without it, and test site breakage with ETP
   Strict on at the same time.
