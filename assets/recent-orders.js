/* Recent orders pop-up: shows REAL website orders only (never made up).
   The list comes from Tina's order script, which reads paid Stripe orders and shares only
   the product, the customer's town (no names, emails or addresses) and when it was ordered.
   If the feed isn't connected, or nothing has sold in the last 14 days, nothing is shown. */
(function () {
  var FEED = ""; // set to the order script's web address + "?recent=1" once connected
  if (!FEED || !window.fetch) return;
  try { if (sessionStorage.getItem("tbtRecentClosed")) return; } catch (e) {}

  var DAY = 864e5, MAX_AGE = 14 * DAY;
  function ago(ms) {
    var m = Math.round(ms / 6e4), h = Math.round(ms / 36e5), d = Math.round(ms / DAY);
    if (m < 60) return m <= 1 ? "just now" : m + " minutes ago";
    if (h < 24) return h === 1 ? "1 hour ago" : h + " hours ago";
    return d === 1 ? "yesterday" : d + " days ago";
  }
  function el(tag, css, text) { var x = document.createElement(tag); if (css) x.style.cssText = css; if (text) x.textContent = text; return x; }

  fetch(FEED).then(function (r) { return r.json(); }).then(function (d) {
    var now = Date.now();
    var list = (d && d.orders || []).filter(function (o) { return o && o.product && o.t && now - o.t < MAX_AGE && now - o.t >= 0; })
      .sort(function (a, b) { return b.t - a.t; }).slice(0, 3);
    if (!list.length) return;

    var box = el("div", "position:fixed;left:16px;bottom:16px;z-index:50;max-width:min(340px,calc(100vw - 32px));background:#fff;color:#4A3B5C;border:1px solid #E7DCEF;border-radius:16px;box-shadow:0 8px 28px rgba(74,59,92,.18);padding:12px 40px 12px 14px;font:600 14.5px/1.4 system-ui,-apple-system,'Segoe UI',Arial,sans-serif;opacity:0;transform:translateY(12px);transition:opacity .35s,transform .35s");
    box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite");
    var text = el("p", "margin:0"), when = el("p", "margin:2px 0 0;font-weight:500;font-size:13px;color:#7D6A90");
    var close = el("button", "position:absolute;top:6px;right:6px;width:32px;height:32px;border:0;background:none;font-size:20px;line-height:1;color:#7D6A90;cursor:pointer", "×");
    close.setAttribute("aria-label", "Close");
    box.append(text, when, close);

    var i = 0, timer, reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function show() {
      var o = list[i % list.length];
      text.textContent = "Someone" + (o.town ? " in " + o.town : "") + " ordered " + o.product;
      when.textContent = "✓ Real order · " + ago(Date.now() - o.t);
      if (!box.isConnected) document.body.appendChild(box);
      requestAnimationFrame(function () { box.style.opacity = "1"; box.style.transform = "none"; });
      timer = setTimeout(hide, 7000);
    }
    function hide() {
      box.style.opacity = "0"; box.style.transform = "translateY(12px)"; i++;
      if (i < list.length && !reduce) timer = setTimeout(show, 25000);
    }
    close.onclick = function () { clearTimeout(timer); box.remove(); try { sessionStorage.setItem("tbtRecentClosed", "1"); } catch (e) {} };
    setTimeout(show, 6000);
  }).catch(function () {});
})();
