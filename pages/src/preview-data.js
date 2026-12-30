/**
 * Sample data for the previews that have no browser behind them: the shell
 * preview (App.jsx) and the embedded start page on the dev server
 * (?embedded=1, no RPM bridge). The numbers are derived from the domain
 * list instead of hardcoded per card, so the privacy cards and the tracker
 * list cannot disagree with each other the way 24 / 18 / 6 once did.
 */

export const PREVIEW_TRACKER_DOMAINS = [
  {
    domain: "doubleclick.net",
    action: "block",
    allowed: false,
    cookieBlockOnly: false,
    blocked: 42,
    sites: ["example.com", "news.example"],
  },
  {
    domain: "facebook.net",
    action: "cookieblock",
    allowed: false,
    cookieBlockOnly: true,
    blocked: 7,
    sites: ["example.com"],
  },
  {
    domain: "analytics.example",
    action: "allow",
    allowed: true,
    cookieBlockOnly: false,
    blocked: 0,
    sites: ["example.com"],
  },
];

const blockedRequests = PREVIEW_TRACKER_DOMAINS.reduce(
  (sum, entry) => sum + entry.blocked,
  0,
);

export const PREVIEW_PRIVACY_STATS = {
  blockedRequests,
  // Learned trackers are the domains actually being blocked, not the
  // allowed one
  trackers: PREVIEW_TRACKER_DOMAINS.filter((entry) => entry.action !== "allow").length,
  cdnServed: 12,
};

// "Trackers prevented in the last 7 days" is the same sample total the
// learned-trackers card reports
export const PREVIEW_TRACKERS_BLOCKED = blockedRequests;

export const previewContainers = (t) => [
  { userContextId: 1, name: t.sampleContainerPersonal, color: "blue" },
  { userContextId: 2, name: t.sampleContainerWork, color: "turquoise" },
  { userContextId: 3, name: t.sampleContainerBanking, color: "green" },
];

/** A fresh copy, so toggling a domain in one preview cannot leak into another. */
export const previewTrackerDomains = () =>
  PREVIEW_TRACKER_DOMAINS.map((entry) => ({ ...entry, sites: [...entry.sites] }));
