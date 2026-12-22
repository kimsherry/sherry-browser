/* Sherry Browser default preferences: only what differs from Firefox.
 * Not shipped. The build reads pref/firefox-branding.js, which carries this same
 * list after the prefs every Firefox branding must define. Edit both together. */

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
