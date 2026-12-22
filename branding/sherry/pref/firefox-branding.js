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

/* Below 5, pasting into the web console asks for confirmation first */
pref("devtools.selfxss.count", 0);

/* Sherry defaults — same list as ../prefs.js */

/* Sherry chrome — read by chrome/scripts/sherry-bootstrap.mjs */
pref("sherry.theme", "dark"); // "dark" | "light" | "system"
pref("sherry.blur.enabled", true);

/* Native vertical tabs; needs the revamped sidebar */
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);

/* Hide the "drag tabs here to pin" promo card above the vertical tabs */
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true);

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
