/* Where did this visitor come from? (Instagram, Google, Facebook, TikTok, another website, or typed the address)
   Worked out from the link they clicked, kept in this browser for 30 days, and passed to Stripe checkout
   as utm_source / utm_medium so each website sale shows where the customer came from.
   No cookies, nothing personal: just the name of the site they came from. */
(function () {
  var KEY = "tbtSource", DAY = 864e5, own = /(^|\.)tinasbespoketreats\.com$/i;
  var SITES = [
    [/instagram\./i, "instagram", "social"], [/(^|\.)(facebook|fb)\.(com|me)$|^l\.facebook\.com$/i, "facebook", "social"],
    [/tiktok\./i, "tiktok", "social"], [/pinterest\./i, "pinterest", "social"], [/youtube\.|youtu\.be/i, "youtube", "social"],
    [/(^|\.)t\.co$|twitter\.|(^|\.)x\.com$/i, "x", "social"], [/whatsapp\./i, "whatsapp", "social"],
    [/(^|\.)google\./i, "google", "organic"], [/(^|\.)bing\./i, "bing", "organic"], [/duckduckgo\./i, "duckduckgo", "organic"],
    [/yahoo\./i, "yahoo", "organic"], [/ecosia\./i, "ecosia", "organic"]
  ];
  function clean(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40); }
  var found = null;
  try {
    var q = new URLSearchParams(location.search);
    if (q.get("utm_source")) found = {source: clean(q.get("utm_source")), medium: clean(q.get("utm_medium")) || "link"};
    else if (q.get("fbclid")) found = {source: "facebook", medium: "social"};
    else if (q.get("gclid")) found = {source: "google", medium: "ads"};
    else if (document.referrer) {
      var host = new URL(document.referrer).hostname;
      if (!own.test(host)) {
        found = {source: clean(host.replace(/^www\./, "")), medium: "referral"};
        for (var i = 0; i < SITES.length; i++) if (SITES[i][0].test(host)) { found = {source: SITES[i][1], medium: SITES[i][2]}; break; }
      }
    }
  } catch (e) {}

  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
  if (saved && Date.now() - saved.at > 30 * DAY) saved = null;
  // A real source (Instagram, Google…) replaces an older one; typing the address in doesn't wipe it.
  if (found) { found.at = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(found)); } catch (e) {} saved = found; }
  window.TBT_SOURCE = saved || {source: "direct", medium: "none"};
})();
