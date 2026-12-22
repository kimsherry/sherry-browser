# Sherry Browser — Privacy & Performance Defaults

Sherry Browser applies safe, native Gecko/Firefox 162 optimizations without breaking website compatibility or adding heavy external daemons.

## 1. Resource-Saving Defaults (`branding/sherry/pref/firefox-branding.js`)

| Preference | Value | Purpose |
| :--- | :--- | :--- |
| `browser.tabs.unloadOnLowMemory` | `true` | Unload inactive background tabs under memory pressure (audio/WebRTC/PiP tabs protected). |
| `browser.lowMemoryResponseMask` | `3` | macOS Release defaults to `0` (ignoring pressure signals); `3` enables tab unloading + cache trimming. |
| `browser.sessionhistory.max_total_viewers` | `4` | Fewer pages kept alive in memory for instant back/forward, counted across all tabs (Firefox default: `-1`, up to `8` depending on RAM). Older history entries still work, they just reload. |
| `network.prefetch-next` | `false` | Stop speculative fetching of unclicked links. |
| `network.dns.disablePrefetch` | `true` | Stop speculative DNS prefetching. |
| `network.http.speculative-parallel-limit` | `0` | No early connections on link hover or address bar input. |
| `browser.ml.chat.enabled` | `false` | Mozilla's AI chatbot sidebar off. |
| `browser.newtabpage.activity-stream.testing.shouldInitializeFeeds` | `false` | Suppress unused Activity Stream background feeds behind Sherry's Start Page. |
| `browser.newtabpage.activity-stream.showSponsored` | `false` | Disable sponsored content. |
| `browser.newtabpage.activity-stream.showSponsoredTopSites` | `false` | Disable sponsored top sites. |
| `browser.newtabpage.activity-stream.unifiedAds.endpoint` | `""` | Clear Mozilla MARS ad-server endpoint. |
| `browser.newtabpage.activity-stream.asrouter.providers.cfr` | `{"id":"cfr","enabled":false}` | Stop fetching Mozilla's recommendation (CFR) messages. |
| `browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons` / `.features` | `false` | Extension and feature recommendations off. |
| `nimbus.rollouts.enabled` | `false` | Disable remote experiment rollouts alongside Normandy/Shield. |

### Intentionally Skipped
- **`dom.ipc.processCount = 1`**: Hurts responsiveness, security isolation, and crashes all tabs when one page misbehaves.
- **`network.predictor.enabled`**: Firefox 162 no longer has this pref; setting it would do nothing.
- **Disabling all UI animations**: Degrades Liquid Glass motion feel (`prefers-reduced-motion` is already respected).

## 2. Anti-Fingerprinting & Tracker/Ad Blocking

| Preference / Patch | Value | Purpose |
| :--- | :--- | :--- |
| `browser.contentblocking.category` | `"strict"` (`sticky_pref`) | Native C++ Enhanced Tracking Protection Strict — automatically enables fingerprinting protection (FPP), social tracker blocking, and query stripping. |
| `patches/0003-default-etp-strict.patch` | Applied | Ensures new profiles initialize `browser.contentblocking.category` as a user value so Firefox does not silently reset it to `"standard"`. |
| `privacy.trackingprotection.allow_list.hasMigratedCategoryPrefs` | `true` | Keeps compatibility exceptions active for major sites on new profiles. |
| `privacy.globalprivacycontrol.enabled` | `true` | Sends `Sec-GPC` header requesting sites not sell/share data. |
| `dom.security.https_only_mode` | `true` | Upgrades every page to HTTPS. Sites without it show a warning page the user can click through. |
| `network.http.referer.XOriginTrimmingPolicy` | `2` | Other sites see only the origin, not the full URL, in `Referer`. |
| `media.peerconnection.ice.default_address_only` | `true` | WebRTC uses only the default network route, so other interfaces' addresses do not leak. |
| `network.trr.mode` | `2` | DNS over HTTPS first, system DNS as the fallback. Lookups go to Firefox's default provider, Cloudflare. |

The optional local Tor proxy is described in [`TOR-MODE.md`](TOR-MODE.md).

### Intentionally Skipped
- **Full `privacy.resistFingerprinting` (RFP)**: Forces UTC timezone, light mode, and fixed window sizing, breaking everyday sites and Sherry's Dark/White UI. ETP Strict uses **Fingerprinting Protection (FPP)** instead for strong protection with high compatibility.

## 3. Two-Stage Ad-Blocking Roadmap

1. **Stage 1 (Active now)**: Built-in **ETP Strict** (native C++ engine, minimal RAM overhead).
2. **Stage 2 (Next / Packaging)**: Evaluate bundling **uBlock Origin** via `distribution/extensions/` (best compatibility & YouTube ad blocking) vs embedding Rust `adblock-rust`.

## 4. Initial Memory Observation (macOS Artifact Build)

During headless Start Page verification on Apple Silicon (macOS `ps` RSS, which double-counts shared pages):
- Parent process (shared across all tabs): **~465 MB**
- Child processes (tab / utility / network): **~34–95 MB each**
- Exact steady-state Blur ON vs Blur OFF comparative benchmark will be recorded in a dedicated benchmark pass.
