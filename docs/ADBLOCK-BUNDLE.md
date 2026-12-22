# Ad Blocking: Built-in, Bundled or Embedded

Evaluation for Stage 2 of the roadmap in [PRIVACY-AND-PERFORMANCE.md](PRIVACY-AND-PERFORMANCE.md).
Engine behavior was read from the `FIREFOX_162_0_2_RELEASE` source and, for 2a, checked
in a build. No memory or speed numbers have been measured.

**Decision:** keep ETP Strict on, and bundle the signed uBlock Origin XPI (2a) as
an add-on the user can turn off. Do not embed our own `adblock-rust` (2b): Gecko already
carries a fork of it.

| | Stage 1: ETP Strict | Stage 2a: uBlock Origin XPI | Stage 2b: adblock-rust |
| :--- | :--- | :--- | :--- |
| Status | Active | Integrated | Not recommended |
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

The XPI is not in git. Without it the build still works, and new profiles download
uBlock Origin from addons.mozilla.org instead.

```bash
scripts/fetch-ublock.sh    # pinned version, checked against its SHA-256
scripts/apply-overlay.sh   # copies it and policies.json into the checkout
```

To update, run `scripts/fetch-ublock.sh --latest`, then copy the version, file URL and
SHA-256 into the script.

| Piece | Role |
| :--- | :--- |
| `branding/sherry/distribution/policies.json` | `normal_installed` policy |
| `branding/sherry/moz.build` | Stages both files in `distribution/` of the built app |
| `patches/0010-package-distribution.patch` | Lets `mach package` include `distribution/`; Firefox only does so in Mozilla's builds |

They end up here:

```text
macOS          Sherry.app/Contents/Resources/distribution/
Windows/Linux  <install dir>/distribution/
                 policies.json
                 extensions/uBlock0@raymondhill.net.xpi
```

**How the two work together.** Gecko copies the XPI into a new profile before policies
run, so the policy finds it installed and does nothing. This works offline. If the XPI is
missing, the policy fetches the add-on from addons.mozilla.org by its ID. Leave
`install_url` out: with it, Gecko downloads the XPI again when the browser restarts, even
though the add-on is already installed.

**What the policy costs.** With `normal_installed` users can turn uBlock Origin off, but
not remove it, and Firefox reports that it is managed by an organization. The XPI does not
need the policy: without `policies.json` it is still installed and enabled, users can
remove it, and only the download fallback is lost.

**Known issue: unpackaged builds.** In `obj-*/dist/Sherry.app`, uBlock Origin can start
with no filters after a restart. It looks active but blocks nothing, because Gecko's
`ExtensionStorageIDB.get` fails with `TransactionInactiveError`. It happened when the
session before had run for about 15 seconds or more. The cause is not known. The app from
`./mach package` and stock Firefox 162.0.2 did not show it, so test ad blocking in the
packaged app.

A full compile does not fix it. On the first full build (2026-12-22, two restarts per
profile), 1 of 3 new profiles lost its filters in the unpackaged app, and 0 of 3 did in the
packaged one.

**Signing.** Release builds require signed add-ons (`MOZ_REQUIRE_SIGNING`), and that
includes distribution add-ons. Ship Mozilla's signed file byte for byte: changing
anything inside, even default settings, breaks the signature.

**Licensing** (not legal advice). uBlock Origin is GPL-3.0; Sherry's Firefox code is
MPL-2.0. An unmodified XPI shipped next to the browser is generally treated as mere
aggregation, so MPL code is unaffected. The XPI carries its own GPL-3.0 text
(`LICENSE.txt`) and the licenses of the libraries inside it. Before a public release we
still have to:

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

1. Finish the licensing items above.
2. Decide whether to keep the policy, given what it costs.
3. Find the cause of the restart issue above.
4. Check that updates from addons.mozilla.org arrive.
5. Compare memory and page load with and without it, and test site breakage with ETP
   Strict on at the same time.
