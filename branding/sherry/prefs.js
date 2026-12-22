/* Sherry Browser default preferences.
 * Default-pref syntax: ship as part of browser/branding/sherry/pref/firefox-branding.js. */

/* Sherry chrome — read by chrome/scripts/sherry-bootstrap.mjs */
pref("sherry.theme", "dark"); // "dark" | "light" | "system"
pref("sherry.blur.enabled", true);

/* Native vertical tabs; needs the revamped sidebar */
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);

/* Hide the "drag tabs here to pin" promo card above the vertical tabs */
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true);
