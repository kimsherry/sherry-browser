/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* Sherry Browser branding prefs, based on browser/branding/unofficial.
 * Loaded after browser/app/profile/firefox.js, so these values win. Only official
 * branding is preprocessed: #ifdef does not work in this file. */

pref("startup.homepage_override_url", "");
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_welcome_url.additional", "");

/* The updater is not built (--disable-updater); these keep the UI that still
 * reads them away from mozilla.org */
pref("app.update.interval", 86400); // 24 hours
pref("app.update.promptWaitTime", 86400); // 24 hours
pref("app.update.url.manual", "https://github.com/kimsherry/sherry-browser");
pref("app.update.url.details", "https://github.com/kimsherry/sherry-browser");
pref("app.update.checkInstallTime.days", 63);
pref("app.update.badgeWaitTime", 345600); // 4 days

/* devtools.selfxss.count is deliberately not set here or in ../prefs.js:
 * Firefox's default keeps the Self-XSS paste warning in the web console
 * until the user confirms pasting. Do not add it to either file. */

/* Sherry defaults — same list as ../prefs.js */

/* Sherry chrome — read by chrome/scripts/sherry-bootstrap.mjs */
pref("sherry.theme", "dark"); // "dark" | "light" | "system"
pref("sherry.blur.enabled", true);
pref("sherry.blur.intensity", 26); // blur radius in px, 0..48
pref("sherry.blur.opacity", 72); // glass surface alpha in %, 10..100
pref("sherry.tor.enabled", false); // route through a local Tor daemon, docs/TOR-MODE.md
pref("sherry.tor.savedPrefs", ""); // internal: user prefs saved while Tor mode is on
pref("sherry.tor.active", false); // internal: Tor proxy prefs are currently applied
pref("sherry.favorites", ""); // Start Page favorites as JSON, empty = built-in list
pref("sherry.updates.check.enabled", true); // ask GitHub for a newer release once a day, never in Tor mode
pref("sherry.trackers.heuristic.enabled", true); // Privacy Badger-like heuristic tracker blocking
pref("sherry.cdn.local.enabled", true); // Decentraleyes-like local CDN emulation

/* Multi-Account Containers-like defaults: native containers with site associations */
pref("privacy.userContext.enabled", true);
pref("privacy.userContext.ui.enabled", true);
pref("privacy.userContext.newTabContainerOnLeftClick.enabled", true);
pref("privacy.containers.switchDuringNavigation.enabled", true);

/* Native vertical tabs; needs the revamped sidebar */
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);

/* Hide the "drag tabs here to pin" promo card above the vertical tabs */
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true);

/* Bookmarks toolbar hidden. By default an empty one shows "Import bookmarks..." on
 * the Start Page, right below the macOS window buttons. */
pref("browser.toolbars.bookmarks.visibility", "never");

/* The startup cache would serve Mozilla's page for about:home instead of Sherry's */
pref("browser.startup.homepage.abouthome_cache.enabled", false);

/* Data reporting off. MOZ_DATA_REPORTING stays defined at build time because
 * browser/moz.configure implies MOZ_SERVICES_HEALTHREPORT, so prefs decide. */
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.usage.uploadEnabled", false);

/* Telemetry pings off */
pref("toolkit.telemetry.server", "");
pref("toolkit.telemetry.archive.enabled", false);
pref("toolkit.telemetry.newProfilePing.enabled", false);
pref("toolkit.telemetry.firstShutdownPing.enabled", false);
pref("toolkit.telemetry.shutdownPingSender.enabled", false);
pref("toolkit.telemetry.bhrPing.enabled", false);
pref("toolkit.telemetry.user_characteristics_ping.opt-out", true);
pref("browser.newtabpage.activity-stream.telemetry", false);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry.privatePing.enabled", false);

/* Mozilla-run remote experiments off */
pref("app.normandy.enabled", false);
pref("app.shield.optoutstudies.enabled", false);
pref("nimbus.rollouts.enabled", false);

/* Memory: unload background tabs when the system runs low. Firefox leaves this off
 * on Linux, and on macOS Release builds the response mask is 0, which ignores the
 * memory pressure signal even with unloading on. 3 = unload tabs + trim caches. */
pref("browser.tabs.unloadOnLowMemory", true);
pref("browser.lowMemoryResponseMask", 3); // read on macOS only

/* Pages kept alive in memory for instant back/forward, across all tabs (Firefox: up
 * to 8, depending on RAM) */
pref("browser.sessionhistory.max_total_viewers", 4);

/* No speculative traffic for links nobody clicked */
pref("network.prefetch-next", false);
pref("network.dns.disablePrefetch", true);
pref("network.http.speculative-parallel-limit", 0);

/* Activity Stream keeps running behind Sherry's Start Page. Despite its name, the
 * testing pref works in release builds: it leaves only the feeds for prefs and top
 * sites, which the address bar uses. The rest keeps ads off if a feed comes back. */
pref("browser.newtabpage.activity-stream.testing.shouldInitializeFeeds", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.unifiedAds.endpoint", ""); // MARS, ads.mozilla.org

/* Mozilla's feature and extension recommendations (CFR) off */
pref("browser.newtabpage.activity-stream.asrouter.providers.cfr", '{"id":"cfr","enabled":false}');
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);

/* Promos for products Sherry does not have. The mobile cards even claim there is a
 * Sherry app for Android and iOS. */
pref("browser.contentblocking.report.show_mobile_app", false); // about:protections
pref("browser.contentblocking.report.hide_vpn_banner", true); // about:protections
pref("browser.vpn_promo.enabled", false);
pref("browser.promo.relay.enabled", false);
pref("browser.preferences.moreFromMozilla", false); // "More from Sherry" in settings
pref("signon.firefoxRelay.feature", ""); // any known value shows the Relay checkbox

/* Tracking protection: Strict. It turns on fingerprinting protection, social
 * tracker blocking and query stripping by itself. Do not add those here: Standard
 * resets them to their defaults, so it could no longer turn them off.
 * Sticky, and applied to new profiles by patches/0003-default-etp-strict.patch. */
sticky_pref("browser.contentblocking.category", "strict");
/* Otherwise new profiles are migrated as old Strict users, which turns off the
 * exceptions that keep major sites working */
pref("privacy.trackingprotection.allow_list.hasMigratedCategoryPrefs", true);

/* Tell sites not to sell or share data (Sec-GPC header) */
pref("privacy.globalprivacycontrol.enabled", true);

/* Connections: HTTPS only (with a click-through error page), origin-only referrer to
 * other sites, and WebRTC limited to the default network interface */
pref("dom.security.https_only_mode", true);
pref("network.http.referer.XOriginTrimmingPolicy", 2);
pref("media.peerconnection.ice.default_address_only", true);

/* DNS over HTTPS first, system DNS as the fallback. Uses Firefox's default provider
 * (network.trr.default_provider_uri, Cloudflare). */
pref("network.trr.mode", 2);

/* No Firefox mascot on the network error pages */
pref("browser.netError.illustration.enabled", false);

/* Mozilla's AI chatbot sidebar off */
pref("browser.ml.chat.enabled", false);

/* Security hardening beyond Firefox defaults */
/* WebRTC: do not expose host candidates (local IPs) */
pref("media.peerconnection.ice.no_host", true);
/* TLS 0-RTT has replay risk */
pref("security.tls.enable_0rtt_data", false);
/* Require RFC 5746 secure renegotiation */
pref("security.ssl.require_safe_negotiation", true);
/* Block mixed passive content (images, etc.) */
pref("security.mixed_content.block_display_content", true);
/* Trim same-origin referrers to scheme+host+port too */
pref("network.http.referer.trimmingPolicy", 2);
/* Do not send a background HTTP request while upgrading to HTTPS */
pref("dom.security.https_only_mode_send_http_background_request", false);
/* Ask before handling unknown file types */
pref("browser.download.always_ask_before_handling_new_types", true);
/* PDF.js: no JavaScript, no XFA, no ML model download */
pref("pdfjs.enableScripting", false);
pref("pdfjs.enableXfa", false);
pref("pdfjs.enableAltTextModelDownload", false);
/* Fingerprinting surface reductions */
pref("dom.battery.enabled", false);
pref("beacon.enabled", false);
pref("privacy.resistFingerprinting.pbmode", true);
/* Remote suggestions and recommendations off */
pref("browser.urlbar.trending.featureGate", false);
pref("browser.urlbar.suggest.trending", false);
pref("browser.search.update", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
