// Tina's Bespoke Treats: "shop the set" order form for celebration boxes.
// Each set page sets window.SET = { id, name, price, leadDays, maxDriveMins, page }.
// Buy now = the set exactly as shown (with the customer's name), paid by card.
// "Want it different?" = a short request that goes into Tina's order book.
(function () {
  "use strict";
  var SET = window.SET || {};
  var CFG = {
    supabase: "https://ecrnwmzdzvpvfxaxolpv.supabase.co",
    key: "sb_publishable_N0yjgQiIWdJXuOllHMs8xQ_uhJxB_sU",
    email: "https://formsubmit.co/ajax/tinasbespoketreats@gmail.com",
    // "Buy now": the Checkout Google script's web app link. Empty = orders come in as requests.
    checkout: "https://script.google.com/macros/s/AKfycbykLWINGX69qbAGYmwM8b5Ocxy2Ee40ZI44HRTRUUTx2hNvjnebuhSefQJU_mHI1G_I/exec",
    orderBook: "https://tinasbespoketreats.com/o-2addf42292e3c9bed28f7597/#enquiry/"
  };
  var LEAD_DAYS = SET.leadDays || 14;            // earliest date: 2 weeks from today
  var MAX_DRIVE_MINS = SET.maxDriveMins || 60;   // max 2 hours there and back = 1 hour each way
  var ZONE_SLOT = "After 8pm (8pm to 9.30pm)";   // congestion zone deliveries are evening only
  var BLOCKED_DAYS = { "2026-12-24": "Christmas Eve", "2026-12-25": "Christmas Day", "2026-12-31": "New Year's Eve", "2027-01-01": "New Year's Day", "2027-01-07": "Thursday 7 January", "2027-01-16": "Saturday 16 January", "2027-02-12": "Friday 12 February" };

  // Hand delivery: same rules as the order book.
  // £14 an hour for the drive there, 55p a mile there and back, to the nearest £1, £6 minimum.
  var CAR = { home: "N9 7LJ", roadFactor: 1.3, minCharge: 6, perMile: 0.55, perHour: 14,
    londonMiles: 12, londonMph: 12, centralMiles: 2.5, centralExtraMins: 15, slowMiles: 5, openMph: 35 };
  var CCZ = [[51.5205,-0.1640],[51.5225,-0.1570],[51.5238,-0.1440],[51.5275,-0.1320],[51.5305,-0.1230],[51.5320,-0.1058],[51.5257,-0.0877],[51.5235,-0.0775],[51.5150,-0.0720],[51.5100,-0.0715],[51.5010,-0.0750],[51.4935,-0.0800],[51.4950,-0.1005],[51.4870,-0.1180],[51.4880,-0.1275],[51.4960,-0.1440],[51.5027,-0.1527],[51.5130,-0.1585]];
  function oneWayMiles(a, b, f) {
    var R = 3958.8, r = function (d) { return d * Math.PI / 180; }, dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.pow(Math.sin(dLon / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(h)) * f;
  }
  function inZone(p) {
    var inside = false;
    for (var i = 0, k = CCZ.length - 1; i < CCZ.length; k = i++) {
      var yi = CCZ[i][0], xi = CCZ[i][1], yj = CCZ[k][0], xj = CCZ[k][1];
      if ((yi > p.lat) !== (yj > p.lat) && p.lon < (xj - xi) * (p.lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function driveMins(home, dest) {
    var c = CAR, one = oneWayMiles(home, dest, c.roadFactor), fromCentre = oneWayMiles({ lat: 51.5074, lon: -0.1278 }, dest, 1);
    if (fromCentre > c.londonMiles) return Math.round(Math.min(one, c.slowMiles) / c.londonMph * 60 + Math.max(0, one - c.slowMiles) / c.openMph * 60);
    return Math.round(one / c.londonMph * 60 + (inZone(dest) || fromCentre <= c.centralMiles ? c.centralExtraMins : 0));
  }
  async function lookup(pc) {
    var r = await fetch("https://api.postcodes.io/postcodes/" + encodeURIComponent(pc.replace(/\s+/g, "")));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("lookup");
    var d = (await r.json()).result; return { lat: d.latitude, lon: d.longitude, postcode: d.postcode };
  }

  // Sets priced per biscuit (SET.each, SET.min) can choose a quantity, and SET.post allows Royal Mail postage.
  // Bows: same charges as every product (heat-sealed wrapping is free)
  function bowFee(q) { return q <= 10 ? 1 : q <= 15 ? 1.5 : q <= 20 ? 2.5 : q <= 30 ? 3 : q <= 40 ? 4 : q <= 50 ? 6.5 : Math.round(q * 13) / 100; }
  function postage(q) { return q <= 20 ? 9 : q <= 35 ? 11 : q <= 50 ? 13 : null; }
  var form = document.getElementById("setForm");
  if (!form) return;
  var $ = function (id) { return document.getElementById(id); };
  var artFiles = [];
  if ($("artFiles")) {
    $("artFiles").addEventListener("change", function () {
      [].forEach.call(this.files, function (f) { if (artFiles.length < 6 && f.size <= 15e6) artFiles.push(f); });
      this.value = ""; drawArt();
    });
    $("artList").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { artFiles.splice(+b.dataset.i, 1); drawArt(); } });
  }
  function drawArt() { $("artList").innerHTML = artFiles.map(function (f, i) { return '<li><span>' + esc(f.name) + '</span><button type="button" data-i="' + i + '">Remove</button></li>'; }).join(""); }
  // Build-your-own box (SET.mix = [names], SET.base = [count, price], SET.extra = price per biscuit above/below base)
  function mixCounts() { return SET.mix ? SET.mix.map(function (m, i) { return Math.max(0, parseInt(val("mix_" + i), 10) || 0); }) : null; }
  // Custom/other shape fee: either a count box in the mix (SET.custom.index) or a drop-down choice (SET.custom.field = value).
  // Price per pack can depend on the chosen shape (small shapes cost less): SET.shapePrices = {"Carrot": 3, ...}.
  function unitPrice() { var p = SET.shapePrices && SET.shapePrices[val("shape")]; return p != null ? p : SET.mixEach; }
  function custOn() { return SET.custom ? (SET.custom.field ? (val(SET.custom.field) === SET.custom.value ? 1 : 0) : mixCounts()[SET.custom.index]) : 0; }
  // Group box (SET.group = { biscuit, icing, sprinkle, minSpend }): people × biscuits each, plus icing bags and sprinkle bags.
  function groupBox() {
    if (!SET.group) return null;
    var n = function (k) { return Math.max(0, parseInt(val(k), 10) || 0); }, g = { people: n("people"), each: n("perPerson"), icing: n("icingBags"), sprinkles: n("sprinkleBags") };
    g.biscuits = g.people * g.each;
    g.cost = g.biscuits * SET.group.biscuit + g.icing * SET.group.icing + g.sprinkles * SET.group.sprinkle;
    g.spend = g.cost + (custOn() ? SET.custom.fee : 0);
    return g;
  }
  function mixText() { var c = mixCounts(); return c ? SET.mix.map(function (m, i) { return c[i] + " × " + m; }).join(", ") : ""; }
  // Per-biscuit wording boxes (SET.slots = [{ name, n, lines, chars, eg }])
  if (SET.slots && $("slots")) {
    var html = "";
    SET.slots.forEach(function (g, gi) {
      html += '<div class="st-group"><p class="st-gh"><b>' + g.n + ' × ' + g.name + '</b> · up to ' + g.lines + ' line' + (g.lines > 1 ? 's' : '') + ', ' + g.chars + ' letters a line</p><div class="st-slots">';
      for (var k = 0; k < g.n; k++) html += '<label class="st-slot"><span>' + g.name + ' ' + (k + 1) + '</span><textarea rows="' + g.lines + '" data-g="' + gi + '" name="slot_' + gi + '_' + k + '" placeholder="' + (g.eg[k % g.eg.length] || "") + '"></textarea></label>';
      html += "</div></div>";
    });
    $("slots").innerHTML = html;
    $("slots").addEventListener("input", function (e) {
      var t = e.target; if (!t.dataset || t.dataset.g === undefined) return;
      var g = SET.slots[+t.dataset.g], v = t.value.toUpperCase().split("\n").slice(0, g.lines).map(function (l) { return l.slice(0, g.chars); }).join("\n");
      if (v !== t.value) { var pos = t.selectionStart; t.value = v; try { t.setSelectionRange(pos, pos); } catch (x) {} }
    });
  }
  function slotText() {
    if (!SET.slots) return "";
    var out = [];
    SET.slots.forEach(function (g, gi) { for (var k = 0; k < g.n; k++) { var el = form.elements["slot_" + gi + "_" + k]; out.push(g.name + " " + (k + 1) + ": " + ((el && el.value.trim()) ? el.value.trim().replace(/\n/g, " / ") : "(blank)")); } });
    return out.join("\n");
  }
  var started = Date.now(), homeAt = null, deliv = { pc: "", state: "", dest: null }, timer;
  function money(n) { return "£" + n.toFixed(2); }
  function val(n) { var el = form.elements[n]; if (!el) return ""; if (el.length && !el.tagName) { for (var i = 0; i < el.length; i++) if (el[i].checked) return el[i].value; return ""; } return (el.value || "").trim(); }
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function nice(s) { var p = s.split("-"); return new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function earliest() { var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + LEAD_DAYS); return iso(d); }

  function delivInfo() {
    if (!deliv.dest || !homeAt) return null;
    var one = oneWayMiles(homeAt, deliv.dest, CAR.roadFactor), miles = Math.round(one * 2 * 10) / 10, mins = driveMins(homeAt, deliv.dest);
    var fee = Math.max(CAR.minCharge, Math.round(miles * CAR.perMile + mins / 60 * CAR.perHour));
    return { fee: fee, miles: miles, mins: mins, zone: inZone(deliv.dest), far: mins > MAX_DRIVE_MINS };
  }
  function checkPostcode() {
    var pc = val("postcode").toUpperCase();
    if (pc === deliv.pc) return;
    deliv.pc = pc; deliv.dest = null; deliv.state = "";
    clearTimeout(timer);
    if (pc.replace(/\s/g, "").length < 5) { update(); return; }
    deliv.state = "checking"; update();
    timer = setTimeout(async function () {
      try {
        homeAt = homeAt || await lookup(CAR.home);
        var d = await lookup(pc);
        if (val("postcode").toUpperCase() !== pc) return;
        deliv.dest = d; deliv.state = d ? "ok" : "notfound";
      } catch (e) { deliv.state = "error"; }
      update();
    }, 500);
  }

  function update() {
    var method = val("method"), lines = [], tbc = [];
    var tier = SET.sizes ? (SET.sizes.filter(function (z) { return z[0] === (parseInt(val("size"), 10) || 0); })[0] || SET.sizes[0]) : null;
    var mq = SET.mix ? mixCounts().reduce(function (a, b) { return a + b; }, 0) : 0;
    var gb = groupBox();
    var q = gb ? gb.biscuits : SET.each ? Math.max(0, parseInt(val("qty"), 10) || 0) : SET.mix ? mq : tier ? tier[0] : (SET.count || 0), total = gb ? gb.cost : SET.each ? q * SET.each : SET.mix ? (mq >= SET.min ? (SET.base ? SET.base[1] + (mq - SET.base[0]) * SET.extra : Math.round(mq * unitPrice() * 100) / 100) : 0) : tier ? tier[1] : SET.price;
    if (SET.mix) {
      var mPost = q >= SET.min && q <= 50, mpr = form.querySelector('input[name="method"][value="post"]');
      if (mpr) { mpr.disabled = !mPost && q >= SET.min; mpr.closest("label").classList.toggle("off", mpr.disabled); if (mpr.disabled && mpr.checked) { form.querySelector('input[name="method"][value="collection"]').checked = true; method = "collection"; } }
      $("qtyHint").textContent = q < SET.min ? (SET.mixUnit ? "You have " + q + " " + SET.mixUnit + (q === 1 ? "" : "s") : "Your box has " + q + " biscuit" + (q === 1 ? "" : "s")) + ". The minimum is " + SET.min + "." : (SET.mixUnit ? "You have " + q + " " + SET.mixUnit + "s" : "Your box has " + q + " biscuits") + ": " + money(total) + "." + (q > 50 ? " Boxes over 50 can't be posted." : "");
    }
    if (gb) {
      var gpr = form.querySelector('input[name="method"][value="post"]');
      if (gpr) { gpr.disabled = q > 50; gpr.closest("label").classList.toggle("off", gpr.disabled); if (gpr.disabled && gpr.checked) { form.querySelector('input[name="method"][value="collection"]').checked = true; method = "collection"; } }
      $("qtyHint").textContent = q + " biscuit" + (q === 1 ? "" : "s") + " in your box." + (q > 50 ? " Boxes over 50 biscuits can't be posted, so please choose collection or hand delivery." : "");
      $("spendHint").textContent = gb.spend < SET.group.minSpend ? "Your box is " + money(gb.spend) + " so far. The minimum spend is " + money(SET.group.minSpend) + ", so please add " + money(SET.group.minSpend - gb.spend) + " more." : "Your box is " + money(gb.spend) + ", before any delivery.";
    }
    if ($("artWrap")) $("artWrap").hidden = val("design") !== "My own artwork";
    form._qty = q;
    if (SET.each) {
      var canPost = q >= SET.min && q <= 50, pr = form.querySelector('input[name="method"][value="post"]');
      if (pr) { pr.disabled = !canPost; pr.closest("label").classList.toggle("off", !canPost); if (!canPost && pr.checked) { form.querySelector('input[name="method"][value="collection"]').checked = true; method = "collection"; } }
      $("qtyHint").textContent = q < SET.min ? "The minimum is " + SET.min + " biscuits." : q + " biscuits × " + money(SET.each) + " = " + money(total) + (q > 50 ? ". Orders over 50 can't be posted." : "");
      if (!SET.message) {
        var nl = val("names").split(/\n/).filter(function (x) { return x.trim(); }).length;
        $("namesHint").textContent = nl ? "You've added " + nl + " name" + (nl === 1 ? "" : "s") + " for " + q + " biscuits." + (nl !== q ? " Please check this matches." : " Perfect.") : "Put one name on each line, " + q + " names in total.";
      }
    }
    $("collectWrap").hidden = method !== "collection";
    $("delivWrap").hidden = method !== "delivery";
    if ($("postWrap")) $("postWrap").hidden = method !== "post";
    var min = earliest(), dateEl = $("date"); dateEl.min = min;
    // Seasonal sets: a last date (SET.maxDate) and one fixed posting day (SET.postDate).
    if (SET.maxDate) dateEl.max = SET.maxDate;
    if (SET.postDate) {
      var todayIso = iso(new Date()), ppr = form.querySelector('input[name="method"][value="post"]'), canP = SET.postOrderBy ? todayIso <= SET.postOrderBy : SET.postDate >= min;
      if (ppr) { ppr.disabled = !canP; ppr.closest("label").classList.toggle("off", !canP); if (!canP && ppr.checked) { form.querySelector('input[name="method"][value="collection"]').checked = true; method = "collection"; $("collectWrap").hidden = false; if ($("postWrap")) $("postWrap").hidden = true; } }
      dateEl.closest("label").hidden = method === "post" || !!SET.collectDays;
      if (SET.orderBy && todayIso > SET.orderBy) { $("setSend").disabled = true; $("setSend").textContent = "Orders closed"; alertMsg($("setErr"), SET.closedNote || "Sorry, orders for this box are now closed."); }
      // Fixed collection days (SET.collectDays): customers tick one instead of using the calendar.
      if (SET.collectDays && $("cdayWrap")) {
        $("cdayWrap").hidden = method !== "collection";
        form.querySelectorAll('input[name="cday"]').forEach(function (r) { r.disabled = r.value < min; r.closest("label").classList.toggle("off", r.disabled); if (r.disabled) r.checked = false; });
        if (method === "collection") { var cd = form.querySelector('input[name="cday"]:checked'); dateEl.value = cd ? cd.value : ""; }
      }
      if (method === "post") dateEl.value = SET.postDate; else if (dateEl.value === SET.postDate && dateEl.dataset.auto) dateEl.value = "";
      dateEl.dataset.auto = method === "post" ? "1" : "";
    }
    if (dateEl.value && dateEl.value < min) dateEl.value = "";
    if (SET.maxDate && dateEl.value > SET.maxDate) dateEl.value = "";
    $("dateHint").textContent = SET.postDate && method === "post" ? SET.postNote : SET.collectDays ? SET.collectNote : SET.maxDate ? (SET.collectNote || "") + " The earliest date you can choose is " + nice(min) + "." : "The earliest date you can choose is " + nice(min) + ", as this set needs at least " + Math.round(LEAD_DAYS / 7) + " weeks’ notice.";
    $("dateLabel").textContent = method === "delivery" ? "Delivery date" : method === "post" ? "Date you need them by" : "Collection date";
    if (gb) {
      lines.push([q + " biscuit" + (q === 1 ? "" : "s") + " (" + gb.people + " people × " + gb.each + ")", money(q * SET.group.biscuit)]);
      lines.push([gb.icing + " royal icing bag" + (gb.icing === 1 ? "" : "s"), money(gb.icing * SET.group.icing)]);
      lines.push([gb.sprinkles + " sprinkle bag" + (gb.sprinkles === 1 ? "" : "s"), money(gb.sprinkles * SET.group.sprinkle)]);
    } else if (SET.each) lines.push([q + " " + SET.unit + (q === 1 ? "" : "s") + " (" + money(SET.each) + " each)", money(total)]);
    else if (SET.mix) lines.push([SET.name + ", " + q + (SET.mixUnit ? " " + SET.mixUnit + (q === 1 ? "" : "s") : " biscuits") + (SET.mixEach ? " (" + money(unitPrice()) + " each)" : ""), q >= SET.min ? money(total) : "Add " + (SET.min - q) + " more"]);
    else if (tier) lines.push([SET.name + ", " + q + " biscuits" + (val("design") === "My own artwork" ? ", your own artwork" : ""), money(total)]);
    else lines.push([SET.name + (val("childName") ? " for " + val("childName") : "") + (val("age") ? ", number " + val("age") : ""), money(SET.price)]);
    var cust = custOn();
    if ($("customWrap")) $("customWrap").hidden = !cust;
    if (cust) { var cn = Math.max(1, parseInt(val("customCount"), 10) || 1), cf = cn * SET.custom.fee; lines.push([SET.custom.label || "New cutter" + (cn > 1 ? "s × " + cn : "") + " for your other shape" + (cn > 1 ? "s" : ""), money(cf)]); total += cf; }
    if (form.elements.finish) lines.push([val("finish") === "None" ? "No metallic finish" : "Initials finished in " + val("finish").toLowerCase(), "Included"]);
    if (form.elements.textColour) lines.push(["Names piped in " + (val("textColour") || "red").toLowerCase(), "Included"]);
    if (SET.fixed) { lines.push([SET.fixed[0], money(SET.fixed[1])]); total += SET.fixed[1]; }
    if (SET.bows) {
      var custom = val("bow") === "custom";
      if ($("bowCustomWrap")) $("bowCustomWrap").hidden = !custom;
      var bf = q >= (SET.min || 1) ? bowFee(q) : 0;
      lines.push(["Individually wrapped, " + (custom ? (val("bowCustom") || "custom colour") : (val("bow") || "satin")).toLowerCase() + " " + (val("bowStyle") || "bow on top").toLowerCase(), money(bf)]); total += bf;
    } else if (SET.wrapOption) {
      // Optional wrapping at a flat price (SET.wrapOption = { fee, label, none }).
      var wOn = val("wrapBow") === "yes";
      if ($("wrapBowColourWrap")) $("wrapBowColourWrap").hidden = !wOn;
      if (wOn) { lines.push([SET.wrapOption.label + (val("wrapBowColour") ? ", " + val("wrapBowColour").toLowerCase() + " bows" : ""), money(SET.wrapOption.fee)]); total += SET.wrapOption.fee; }
      else lines.push([SET.wrapOption.none, "Included"]);
    } else lines.push([SET.wrapLine || "Individually wrapped in cellophane", "Included"]);
    if (form.elements.pearls) lines.push([val("pearls") === "No pearls" ? "No pearls" : "White pearl details", "Included"]);
    form._deliv = null; form._far = false;
    var dq = $("delivQuote"), morning = form.querySelector('input[name="slot"][value="10am to 1.30pm"]'), eve = form.querySelector('input[name="slot"][value="7pm to 9.30pm"]'), late = form.querySelector('input[name="slot"][value="' + ZONE_SLOT + '"]');
    if (method === "collection") lines.push(["Collection, Edmonton N9" + (val("collectTime") ? ", " + val("collectTime") : ""), "Free"]);
    else if (method === "post") { var pc = SET.postFee != null ? SET.postFee : (postage(q) || 0); lines.push(["Royal Mail Tracked 24 postage & packaging", money(pc)]); total += pc; }
    else {
      var d = delivInfo();
      var zone = !!(d && d.zone);
      morning.disabled = eve.disabled = zone; late.closest("label").hidden = !zone;
      morning.closest("label").hidden = eve.closest("label").hidden = zone;
      if (zone) late.checked = true; else if (late.checked) morning.checked = true;
      if (d && d.far) {
        form._far = true;
        lines.push(["Hand delivery", "Not available"]);
        dq.textContent = "Sorry, that's more than 2 hours there and back from Edmonton N9, so I can't deliver there. Please choose collection, or use “Want it different?” below to ask me.";
      } else if (d) {
        lines.push(["Hand delivery to " + deliv.dest.postcode + ", " + val("slot"), money(d.fee)]); total += d.fee; form._deliv = d;
        dq.textContent = "Hand delivery to " + deliv.dest.postcode + ": " + money(d.fee) + " (about " + Math.round(d.miles) + " miles there and back)." + (zone ? " This address is in the London Congestion Charge zone, so I deliver there after 8pm only." : "");
      } else {
        lines.push(["Hand delivery", "Enter postcode"]); tbc.push("delivery");
        dq.textContent = deliv.state === "checking" ? "Working out your delivery price…" : deliv.state === "notfound" ? "I couldn't find that postcode. Please check it." :
          deliv.state === "error" ? "I couldn't work out the price just now. Please try again in a moment." : "Enter your postcode to see your delivery price.";
      }
    }
    $("sumLines").innerHTML = lines.map(function (l) { return "<dt>" + esc(l[0]) + "</dt><dd>" + esc(l[1]) + "</dd>"; }).join("");
    $("sumTotal").textContent = money(total); $("barTotal").textContent = money(total);
    form._total = total; form._lines = lines; form._tbc = tbc;
    $("setSend").textContent = SET.orderBy && iso(new Date()) > SET.orderBy ? "Orders closed" : "Buy now · " + money(total);
    $("payNote").textContent = CFG.checkout ? "Secure checkout by Stripe. Cards, Apple Pay and Google Pay accepted. Your order and date are confirmed once paid." :
      "Secure card checkout is coming soon. For now your order comes to me and I'll email you my business bank details to pay by transfer. Your order and date are confirmed once paid.";
  }
  function alertMsg(el, m) { el.textContent = m; el.hidden = false; }

  function check() {
    var need = [], method = val("method");
    if (SET.custom && SET.custom.upload && custOn() && !artFiles.length) need.push(["artFiles", "your shape, logo or artwork (please upload it)"]);
    if (SET.each) {
      if (form._qty < SET.min) need.push(["qty", "at least " + SET.min + " biscuits"]);
      if (SET.message) { if (!val("message")) need.push(["message", SET.messageNeed || "the names and date for your stamp"]); }
      else if (!val("names")) need.push(["names", "the names for your biscuits"]);
      if (SET.bows && (val("bow") === "custom" ? !val("bowCustom") : !val("bow"))) need.push([val("bow") === "custom" ? "bowCustom" : "bow", "your bow colour"]);
    } else if (SET.group) { var g0 = groupBox();
      if (!g0.people) need.push(["people", "how many people"]);
      if (!g0.each) need.push(["perPerson", "how many biscuits each"]);
      if (g0.biscuits && g0.spend < SET.group.minSpend) need.push(["people", money(SET.group.minSpend - g0.spend) + " more to reach the " + money(SET.group.minSpend) + " minimum spend"]);
      if (custOn() && !val("customShape")) need.push(["customShape", "what you’d like for your custom shape"]);
      if (g0.icing && !val("icingColours")) need.push(["icingColours", "your icing colours"]);
      (SET.required || []).forEach(function (r) { if (!val(r[0])) need.push(r); });
    } else if (SET.mix) { if (form._qty < SET.min) need.push(["mix_0", "at least " + SET.min + " " + (SET.mixUnit ? SET.mixUnit + "s" : "biscuits in your box") + " (you have " + form._qty + ")"]);
      if (custOn() && !val("customShape")) need.push(["customShape", "which other shape you’d like"]);
      (SET.required || []).forEach(function (r) { if (!val(r[0])) need.push(r); });
    } else if (SET.artwork && val("design") === "My own artwork" && !artFiles.length && !val("artNote")) { need.push(["artFiles", "your artwork (add a file, or tell me about it)"]);
    } else if (SET.slots) {
      var blank = 0; SET.slots.forEach(function (g, gi) { for (var k = 0; k < g.n; k++) { var el = form.elements["slot_" + gi + "_" + k]; if (!el || !el.value.trim()) blank++; } });
      if (blank) need.push(["slots", "the wording for every biscuit (" + blank + " still blank)"]);
    } else if (!SET.noName && !val("childName")) need.push(["childName", "the name for the name biscuits"]);
    if (!SET.each && !SET.group && !SET.mix) (SET.required || []).forEach(function (r) { if (!val(r[0])) need.push(r); });
    if (method === "post" && !val("postAddress")) need.push(["postAddress", "your postal address"]);
    if (method === "collection" && !val("collectTime")) need.push(["collectTime", "your collection time"]);
    if (!val("date")) need.push(SET.collectDays && method === "collection" ? ["cdayWrap", "your collection day"] : ["date", "your date"]);
    else if (val("date") < $("date").min) need.push(["date", "a date on or after " + nice($("date").min)]);
    else if (SET.maxDate && val("date") > SET.maxDate) need.push(["date", "a date on or before " + nice(SET.maxDate)]);
    else if (BLOCKED_DAYS[val("date")]) need.push(["date", "another date (I'm closed on " + BLOCKED_DAYS[val("date")] + ")"]);
    if (method === "delivery") {
      if (!form._deliv && !form._far) need.push(["postcode", "a delivery postcode I can find"]);
      if (form._far) need.push(["postcode", "collection, as that postcode is too far for delivery"]);
      if (!val("address")) need.push(["address", "your delivery address"]);
    }
    if (!val("name")) need.push(["name", "your name"]);
    if (!/^\S+@\S+\.\S+$/.test(val("email"))) need.push(["email", "a valid email"]);
    if (val("phone").replace(/\D/g, "").length < 10) need.push(["phone", "your phone number"]);
    if (need.length) { alertMsg($("setErr"), "Please add " + need.map(function (n) { return n[1]; }).join(", ") + "."); var f = $(need[0][0]); if (f) f.focus(); return false; }
    $("setErr").hidden = true; return true;
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (c) { return (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16); });
  }
  async function save(record, subject, groups) {
    var saved = false, emailed = false;
    try { var r = await fetch(CFG.supabase + "/rest/v1/enquiries", { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(record) }); saved = r.ok; } catch (e) {}
    if (!saved) try {
      var mail = { _subject: subject, _replyto: record.email, _template: "table", _captcha: "false" };
      groups.forEach(function (g) { g.rows.forEach(function (r) { mail[g.title + " · " + r[0]] = r[1]; }); });
      var r2 = await fetch(CFG.email, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(mail) }); emailed = r2.ok;
    } catch (e) {}
    return saved ? "saved" : emailed ? "emailed" : "";
  }

  $("setSend").addEventListener("click", async function () {
    if (SET.orderBy && iso(new Date()) > SET.orderBy) { alertMsg($("setErr"), SET.closedNote || "Sorry, orders for this box are now closed."); return; }
    if (form.elements.website.value || Date.now() - started < 5000) return;
    if (!check()) return;
    var btn = this; btn.disabled = true; btn.textContent = "Sending…";
    var id = uuid(), method = val("method");
    var methodName = method === "collection" ? "Collection from Edmonton N9 at " + val("collectTime") : method === "post" ? "Royal Mail Tracked 24 (postage & packaging)" : "Hand delivery to " + deliv.dest.postcode + ", " + val("slot");
    var groups = [
      { title: SET.name, rows: SET.each ? [["Set", SET.contents], ["Quantity", form._qty + " biscuits"]].concat(SET.message ? [[SET.messageLabel || "Stamp wording", val("message")], ["Bow", (val("bow") === "custom" ? val("bowCustom") : val("bow")) + ", " + val("bowStyle")]].concat(form.elements.finish ? [["Finish", val("finish")]] : []) : [["Names", val("names")], ["Colour of names", val("textColour") || "Red"]]).concat([["Notes", val("notes") || "None"]])
        : [["Set", SET.contents]].concat(SET.noName && !val("childName") ? [] : [[SET.nameLabel || "Name on the biscuits", val("childName") || "Not given"]]).concat(form.elements.age ? [["Age", val("age")]] : []).concat(SET.mix ? [["Your box", mixText()], ["Total", form._qty + " " + (SET.mixUnit ? SET.mixUnit + "s" : "biscuits")]] : []).concat(SET.group ? [["Your box", groupBox().people + " people, " + groupBox().each + " biscuits each (" + form._qty + " biscuits), " + groupBox().icing + " royal icing bags, " + groupBox().sprinkles + " sprinkle bags"]] : []).concat((SET.fields || []).filter(function (f) { return val(f[0]); }).map(function (f) { return [f[1], val(f[0])]; })).concat(SET.sizes ? [["Box size", form._qty + " biscuits"]] : []).concat(SET.artwork ? [["Design", val("design") || "Set design"]].concat(val("design") === "My own artwork" ? [["Artwork notes", val("artNote") || "None"], ["Artwork files", artFiles.length ? artFiles.length + " uploaded (see files)" : "None, customer will send"]] : []) : []).concat(SET.slots ? [["Wording", slotText()]] : []).concat(form.elements.pearls ? [["Pearls", val("pearls")]] : []).concat(SET.bows ? [["Bow", (val("bow") || "White") + ", " + (val("bowStyle") || "bow on top")]] : []).concat([["Notes", val("notes") || "None"]]) },
      { title: "Getting the order", rows: [["Method", methodName], [SET.postDate && method === "post" ? "Posted on" : "Date", nice(val("date")) + (SET.postDate && method === "post" && SET.arriveBy ? " (should arrive by " + nice(SET.arriveBy) + ")" : "")]].concat(method === "post" ? [["Postal address", val("postAddress")]] : []).concat(method === "delivery" ? [["Delivery address", val("address")], ["Delivery estimate", "About " + Math.round(form._deliv.miles) + " miles there and back, about " + form._deliv.mins + " mins each way" + (form._deliv.zone ? ", congestion zone (after 8pm)" : "")]] : []) },
      { title: "Price", rows: form._lines.concat([["Total", money(form._total)]]) },
      { title: "Customer", rows: [["Name", val("name")], ["Email", val("email")], ["Phone", val("phone")], ["Allergies or notes", val("notes") || "None"]] }
    ];
    var uploaded = [];
    if (val("design") === "My own artwork" || (SET.custom && SET.custom.upload && custOn())) for (var fi = 0; fi < artFiles.length; fi++) {
      btn.textContent = "Uploading artwork " + (fi + 1) + " of " + artFiles.length + "…";
      try { var fpath = id + "/" + (fi + 1) + "-" + artFiles[fi].name.replace(/[^\w.\-]+/g, "_").slice(-60);
        var ru = await fetch(CFG.supabase + "/storage/v1/object/enquiry-uploads/" + fpath, { method: "POST", headers: { apikey: CFG.key, "Content-Type": artFiles[fi].type || "application/octet-stream", "x-upsert": "false" }, body: artFiles[fi] });
        if (ru.ok) uploaded.push({ path: fpath, name: artFiles[fi].name, label: "Artwork " + (fi + 1) }); } catch (e) {}
    }
    var raw = { product: "set", set: SET.id, mix: mixText(), group: groupBox(), fields: (SET.fields || []).reduce(function (o, f) { o[f[0]] = val(f[0]); return o; }, {}), finish: val("finish"), size: SET.sizes ? form._qty : null, design: val("design"), artNote: val("artNote"), wording: slotText(), pearls: val("pearls"), qty: form._qty, message: val("message"), bow: val("bow") === "custom" ? val("bowCustom") : val("bow"), bowStyle: val("bowStyle"), names: val("names"), textColour: val("textColour"), postAddress: val("postAddress"), childName: val("childName"), age: val("age"), method: method, collectTime: val("collectTime"), slot: val("slot"), postcode: val("postcode"), address: val("address"), date: val("date"), priceTotal: form._total, notes: val("notes") };
    var record = { id: id, source: "website", status: "new", name: val("name"), email: val("email"), phone: val("phone"),
      product: "Custom biscuits", event: SET.name, date_needed: val("date") || null, budget: money(form._total), answers: groups, files: uploaded, raw: raw };
    raw.buyNow = !!CFG.checkout; // paid straight away: no enquiry thank-you email
    var ok = await save(record, "Order 🍪 - " + record.name + " (" + SET.name + ")", groups);
    if (!ok) { alertMsg($("setErr"), "Sorry, your order couldn't be sent just now. Please try again in a moment, or message me on Instagram @tinasbespoketreats."); btn.disabled = false; update(); return; }
    if (ok === "saved" && CFG.checkout) {
      btn.textContent = "Opening secure checkout…";
      try {
        var r3 = await fetch(CFG.checkout, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ answers: groups, product: "set", set: SET.id, id: id, fields: { wrapBow: val("wrapBow") }, qty: form._qty, mix: mixCounts(), group: groupBox(), custom: custOn(), customCount: val("customCount"), shape: val("shape"), size: SET.sizes ? form._qty : null, design: val("design"), bow: !!SET.bows, childName: val("childName"), age: val("age"), method: method, postcode: val("postcode"), slot: val("slot"), date: val("date"), name: val("name"), email: val("email") }) });
        var c = await r3.json();
        if (c.url) {
          if (window.gtag) gtag("event", "begin_checkout", { item_category: "Celebration sets", value: form._total, currency: "GBP" });
          if (window.top !== window.self) { $("setErr").innerHTML = '<a href="' + c.url + '" target="_blank" rel="noopener">Continue to secure checkout →</a>'; $("setErr").hidden = false; btn.textContent = "Checkout opened"; return; }
          window.location.href = c.url; return;
        }
      } catch (e) {}
    }
    form.hidden = true; $("setSummary").hidden = true; $("pbBar").hidden = true;
    $("setDone").hidden = false; $("setDone").scrollIntoView({ block: "center" });
    if (window.gtag) gtag("event", "generate_lead", { item_category: "Celebration sets", value: form._total, currency: "GBP" });
  });

  // "Want it different?"
  var alt = document.getElementById("altForm");
  if (alt) $("altSend").addEventListener("click", async function () {
    var g = function (n) { return (alt.elements[n].value || "").trim(); };
    if (alt.elements.website.value || Date.now() - started < 5000) return;
    var need = [];
    if (!SET.altFields && !g("change")) need.push("what you'd like different");
    (SET.altRequired || []).forEach(function (r) { if (!g(r[0])) need.push(r[1]); });
    if (SET.altFields && g("altDate") && (BLOCKED_DAYS[g("altDate")] || (SET.maxDate && g("altDate") > SET.maxDate))) need.push(SET.maxDate && g("altDate") > SET.maxDate ? "a date on or before " + nice(SET.maxDate) : "another date (I'm closed on " + (BLOCKED_DAYS[g("altDate")] || "that day") + ")");
    if (!g("altName")) need.push("your name");
    if (!/^\S+@\S+\.\S+$/.test(g("altEmail"))) need.push("a valid email");
    if (need.length) { alertMsg($("altErr"), "Please add " + need.join(", ") + "."); return; }
    $("altErr").hidden = true;
    var btn = this; btn.disabled = true; btn.textContent = "Sending…";
    var groups = [{ title: "Change request: " + SET.name, rows: [["Based on", SET.name + " (" + SET.contents + (SET.price ? ", " + money(SET.price) : "") + ")"], ["What they'd like different", g("change") || "See below"]].concat((SET.altFields || []).map(function (f) { return [f[1], g(f[0]) || "Not given"]; })).concat([["Date needed", g("altDate") ? nice(g("altDate")) : "Not given"]]) },
      { title: "Customer", rows: [["Name", g("altName")], ["Email", g("altEmail")], ["Phone", g("altPhone") || "Not given"]] }];
    var record = { id: uuid(), source: "website", status: "new", name: g("altName"), email: g("altEmail"), phone: g("altPhone"),
      product: "Custom biscuits", event: SET.name + " (changes)", date_needed: g("altDate") || null, budget: "To quote", answers: groups, files: [], raw: { product: "set-change", set: SET.id, change: g("change") } };
    var ok = await save(record, "Bespoke Order Enquiry 🍪 - " + record.name + " (" + SET.name + ", changes)", groups);
    if (!ok) { alertMsg($("altErr"), "Sorry, that couldn't be sent just now. Please try again, or message me on Instagram @tinasbespoketreats."); btn.disabled = false; btn.textContent = "Send to Tina"; return; }
    alt.hidden = true; $("altDone").hidden = false;
    if (window.gtag) gtag("event", "generate_lead", { item_category: "Celebration set changes", currency: "GBP" });
  });

  form.addEventListener("input", function (e) { if (e.target.name === "postcode") checkPostcode(); $("setErr").hidden = true; update(); });
  form.addEventListener("change", update);
  form.addEventListener("submit", function (e) { e.preventDefault(); });
  update();
  var qs = location.search;
  if (/[?&]paid=1/.test(qs)) {
    var sid = (qs.match(/[?&]s=(cs_[A-Za-z0-9_]+)/) || [])[1]; // ask for the thank-you emails straight away
    if (sid && CFG.checkout) fetch(CFG.checkout, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ paidCheck: sid }) }).catch(function () {});
    form.hidden = true; $("setSummary").hidden = true; $("pbBar").hidden = true;
    $("setDoneTitle").textContent = "Thank you, your order is confirmed! 💜";
    $("setDoneText").textContent = "Your payment went through and your receipt is on its way by email. I'll be in touch about collection or delivery.";
    $("setDone").hidden = false; setTimeout(function () { $("setDone").scrollIntoView({ block: "center" }); }, 80);
    if (window.gtag) gtag("event", "purchase", { item_category: "Celebration sets", currency: "GBP" });
  }
})();
