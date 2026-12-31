// Tina's Bespoke Treats: personalised photo biscuit order builder.
// Works out the price as the customer chooses, blocks dates that are too soon,
// and sends the order request (with photos) into Tina's private order book.
(function () {
  "use strict";
  var CFG = {
    supabase: "https://ecrnwmzdzvpvfxaxolpv.supabase.co",
    key: "sb_publishable_N0yjgQiIWdJXuOllHMs8xQ_uhJxB_sU",
    bucket: "enquiry-uploads",
    email: "https://formsubmit.co/ajax/tinasbespoketreats@gmail.com",
    // "Buy now": the Photo Biscuit Checkout Google script's web app link. Empty = orders come in as requests.
    checkout: "https://script.google.com/macros/s/AKfycbykLWINGX69qbAGYmwM8b5Ocxy2Ee40ZI44HRTRUUTx2hNvjnebuhSefQJU_mHI1G_I/exec",
    orderBook: "https://tinasbespoketreats.com/o-2addf42292e3c9bed28f7597/#enquiry/",
    maxFiles: 10, maxMB: 15
  };
  // Box prices before add-ons
  var BASE = { 6: 25, 12: 45, 18: 63, 24: 84, 30: 105, 36: 126, 42: 147, 48: 168 };
    function piping(q) { return 0.20; }  // icing outline price per biscuit
  function packaging(q) { return 0; }  // packaging is included in postage & packaging
  function postage(q) { return q <= 20 ? 9 : q <= 35 ? 11 : q <= 50 ? 13 : null; }  // same for every product
  // Bows: heat-sealed wrapping is free, a satin bow is charged by order size
  function bowFee(q) { return q <= 10 ? 1 : q <= 15 ? 1.5 : q <= 20 ? 2.5 : q <= 30 ? 3 : q <= 40 ? 4 : q <= 50 ? 6.5 : null; }
  var LEAD_WORKING_DAYS = 10, CUSTOM_BOW_DAYS = 21;
  // Bank holidays in England (no baking days)
  var HOLIDAYS = ["2026-12-25", "2026-12-28", "2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28",
    "2028-01-03", "2028-04-14", "2028-04-17", "2028-05-01", "2028-05-29", "2028-08-28", "2028-12-25", "2028-12-26"];
  var DRAFT = "tbt-photo-order";
  // Days Tina is closed (customers can't choose these)
  var BLOCKED_DAYS = { "2026-12-24": "Christmas Eve", "2026-12-25": "Christmas Day", "2026-12-31": "New Year's Eve", "2027-01-01": "New Year's Day", "2027-01-07": "Thursday 7 January", "2027-01-16": "Saturday 16 January", "2027-02-12": "Friday 12 February" };

  var form = document.getElementById("pbForm");
  if (!form) return;
  var $ = function (id) { return document.getElementById(id); };
  var started = Date.now(), files = [];
  function money(n) { return "£" + n.toFixed(2); }
  function val(n) { var el = form.elements[n]; if (!el) return ""; if (el.length && !el.tagName) { for (var i = 0; i < el.length; i++) if (el[i].checked) return el[i].value; return ""; } return el.type === "checkbox" ? el.checked : (el.value || "").trim(); }
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function nice(s) { var p = s.split("-"); return new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); }

  function earliest(customBow) {
    var d = new Date(); d.setHours(12, 0, 0, 0);
    var n = 0;
    while (n < LEAD_WORKING_DAYS) {
      d.setDate(d.getDate() + 1);
      var day = d.getDay();
      if (day !== 0 && day !== 6 && HOLIDAYS.indexOf(iso(d)) < 0) n++;
    }
    if (customBow) {
      var c = new Date(); c.setHours(12, 0, 0, 0); c.setDate(c.getDate() + CUSTOM_BOW_DAYS);
      if (c > d) d = c;
    }
    return iso(d);
  }


  // ---- Hand delivery price (same rules as the order book) ----
  // £14 an hour for the drive there, plus 55p a mile there and back, to the nearest £1, £6 minimum,
  // plus the £18 London Congestion Charge for morning deliveries inside the zone.
  // Drive time: 12mph within 12 miles of central London (+15 mins in the centre); outside, first 5 miles at 12mph then 35mph.
  var CAR = { home: "N9 7LJ", roadFactor: 1.3, minCharge: 6, perMile: 0.55, perHour: 14, congestion: 18,
    londonMiles: 12, londonMph: 12, centralMiles: 2.5, centralExtraMins: 15, slowMiles: 5, openMph: 35, maxMiles: 45 };
  var CCZ = [[51.5205,-0.1640],[51.5225,-0.1570],[51.5238,-0.1440],[51.5275,-0.1320],[51.5305,-0.1230],[51.5320,-0.1058],[51.5257,-0.0877],[51.5235,-0.0775],[51.5150,-0.0720],[51.5100,-0.0715],[51.5010,-0.0750],[51.4935,-0.0800],[51.4950,-0.1005],[51.4870,-0.1180],[51.4880,-0.1275],[51.4960,-0.1440],[51.5027,-0.1527],[51.5130,-0.1585]];
  function oneWayMiles(a, b, factor) {
    var R = 3958.8, rad = function (d) { return d * Math.PI / 180; }, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.pow(Math.sin(dLon / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(h)) * factor;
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
  var homeAt = null, deliv = { pc: "", state: "", dest: null }, delivTimer;
  async function lookup(pc) {
    var r = await fetch("https://api.postcodes.io/postcodes/" + encodeURIComponent(pc.replace(/\s+/g, "")));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("lookup");
    var d = (await r.json()).result; return { lat: d.latitude, lon: d.longitude, postcode: d.postcode };
  }
  function delivFee(morning) {
    if (!deliv.dest || !homeAt) return null;
    var one = oneWayMiles(homeAt, deliv.dest, CAR.roadFactor), miles = Math.round(one * 2 * 10) / 10, mins = driveMins(homeAt, deliv.dest);
    var cc = morning && inZone(deliv.dest);
    var fee = Math.max(CAR.minCharge, Math.round(miles * CAR.perMile + mins / 60 * CAR.perHour)) + (cc ? CAR.congestion : 0);
    return { fee: fee, miles: miles, oneWay: one, cc: cc, far: one > CAR.maxMiles };
  }
  function checkPostcode() {
    var pc = val("postcode").toUpperCase();
    if (pc === deliv.pc) return;
    deliv.pc = pc; deliv.dest = null; deliv.state = "";
    clearTimeout(delivTimer);
    if (pc.replace(/\s/g, "").length < 5) { update(); return; }
    deliv.state = "checking"; update();
    delivTimer = setTimeout(async function () {
      try {
        homeAt = homeAt || await lookup(CAR.home);
        var d = await lookup(pc);
        if (val("postcode").toUpperCase() !== pc) return;
        deliv.dest = d; deliv.state = d ? "ok" : "notfound";
      } catch (e) { deliv.state = "error"; }
      update();
    }, 500);
  }

  function qty() {
    var q = val("qty");
    if (q === "more") { var m = parseInt(val("qtyMore"), 10); return isNaN(m) ? null : m; }
    return parseInt(q, 10);
  }

  function state() {
    var q = qty(), more = val("qty") === "more";
    var s = { q: q, more: more, shape: val("shape"), piping: val("piping"), pearls: val("piping") && val("pearls"),
      wrap: val("wrap"), bow: val("bow"), bowStyle: val("bowStyle") || "Standard satin bow", method: val("method") };
    s.customBow = s.wrap === "bow" && s.bow === "custom";
    s.canPost = !more && q && q <= 50;
    return s;
  }

  function update() {
    var s = state();
    $("moreWrap").hidden = !s.more;
    $("pipingMore").hidden = !s.piping;
    $("pearlMore").hidden = !s.pearls;
    $("bowMore").hidden = s.wrap !== "bow";
    $("bowCustomWrap").hidden = !s.customBow;
    $("bowCustomNote").hidden = !s.customBow;

    // Postage only for heat-sealed orders of up to 50
    var post = form.querySelector('input[name="method"][value="post"]');
    post.disabled = !s.canPost;
    $("postChoice").classList.toggle("off", !s.canPost);
    $("postSmall").textContent = s.canPost ? "Posted orders are sealed in cellophane to keep them fresh." :
      (s.more || (s.q && s.q > 50)) ? "Not available for orders of more than 50 biscuits. Hand delivery is recommended for large orders." : "Choose “individually heat-sealed, no bow” to post your order.";
    if (!s.canPost && post.checked) { form.querySelector('input[name="method"][value="collection"]').checked = true; s.method = "collection"; }
    // White box only can't be posted (handled above) and is for collection/delivery
    $("postcodeWrap").hidden = s.method !== "delivery";
    $("collectWrap").hidden = s.method !== "collection";
    $("slotWrap").hidden = s.method !== "delivery";
    $("addressWrap").hidden = s.method === "collection";
    $("addressLabel").textContent = s.method === "delivery" ? "Delivery address" : "Postal address";
    $("dateLabel").textContent = s.method === "post" ? "Date you need them by" : s.method === "delivery" ? "Delivery date" : "Preferred collection date";

    // Dates
    var min = earliest(s.customBow), dateEl = $("date");
    dateEl.min = min;
    $("dateHint").textContent = "The earliest date you can choose is " + nice(min) + (s.customBow ? ", as custom bow colours need at least 3 weeks." : ", as photo biscuits need at least 10 working days.") +
      (s.method === "post" ? " Posted orders are sent a few days before this date." : "");
    if (dateEl.value && dateEl.value < min) dateEl.value = "";

    // Packaging note
    $("packNote").textContent = !s.q ? "" : s.method === "post" ? "Packaging is included in your postage & packaging price." : "Packaging is free for collection and hand delivery.";

    // Summary
    var lines = [], total = 0, tbc = [];
    if (s.more) {
      lines.push([(s.q || "?") + " " + s.shape.toLowerCase() + " photo biscuits", "To confirm"]);
      tbc.push("the biscuit price");
    } else {
      lines.push([s.q + " " + s.shape.toLowerCase() + " photo biscuits", money(BASE[s.q])]); total += BASE[s.q];
    }
    var n = s.q || 0;
    if (s.piping) { var pr = piping(n); lines.push(["Hand-piped outline" + (val("pipingColour") ? " (" + val("pipingColour") + ")" : ""), money(pr * n)]); total += pr * n; }
    if (s.pearls) lines.push([val("pearlColour") + " edible pearls", "Free"]);
    var wrapName = { box: "White box, no wrapping", sealed: "Individually heat-sealed", bow: "Individually wrapped, " + (s.customBow ? (val("bowCustom") || "custom") : s.bow.toLowerCase()) + " " + s.bowStyle.toLowerCase() }[s.wrap];
    if (s.wrap === "bow" && n) { var bf = bowFee(n); lines.push([wrapName, bf === null ? "To confirm" : money(bf)]); if (bf !== null) total += bf; }
    else lines.push([wrapName, "Included"]);
    if (n) { var p = s.method === "post" ? packaging(n) : 0; if (s.method !== "post") lines.push(["Packaging", "Free"]); total += p; }
    if (s.method === "collection") lines.push(["Collection, Edmonton N9" + (val("collectTime") ? ", " + val("collectTime") : ""), "Free"]);
    var dq = $("delivQuote"); dq.hidden = s.method !== "delivery";
    if (s.method === "delivery") {
      var df = delivFee(val("slot") === "10am to 1.30pm");
      form._deliv = null;
      if (df && !df.far) {
        lines.push(["Hand delivery to " + deliv.dest.postcode + ", " + val("slot"), money(df.fee)]); total += df.fee; form._deliv = df;
        dq.textContent = "Hand delivery to " + deliv.dest.postcode + ": " + money(df.fee) + " (about " + Math.round(df.miles) + " miles there and back" + (df.cc ? ", including the £18 London Congestion Charge" : "") + ").";
      } else {
        lines.push(["Hand delivery, " + val("slot"), "From £6"]); tbc.push("hand delivery");
        dq.textContent = df && df.far ? "That's a little further than I usually deliver, so I'll confirm the delivery price with you." :
          deliv.state === "checking" ? "Working out your delivery price…" : deliv.state === "notfound" ? "I couldn't find that postcode. Please check it." :
          deliv.state === "error" ? "I couldn't work out the price just now, so I'll confirm it with you." : "Enter your postcode to see your delivery price.";
      }
    }
    if (s.method === "post") { var pc = postage(n); lines.push(["Royal Mail Tracked 24 postage & packaging", money(pc)]); total += pc; }
    $("sumLines").innerHTML = lines.map(function (l) { return "<dt>" + esc(l[0]) + "</dt><dd>" + esc(l[1]) + "</dd>"; }).join("");
    var t = money(total) + (tbc.length ? " +" : "");
    $("sumTotal").textContent = t; $("barTotal").textContent = t;
    $("sumExtra").textContent = tbc.length ? "Plus " + tbc.join(" and ") + ", which I'll confirm with you, so this one comes in as an order request and I'll email you my business bank details to pay by transfer." : "";
    var canBuy = !tbc.length && total > 0;
    if (!$("pbSend").disabled) $("pbSend").textContent = canBuy ? "Buy now · " + money(total) : "Send my order request";
    $("payNote").textContent = canBuy ? "Secure checkout by Stripe. Cards, Apple Pay and Google Pay accepted. Your order and date are confirmed once paid." : "No payment is taken now. I'll check your order and email you my business bank details to pay by transfer.";
    $("barBtn").textContent = canBuy ? "Buy now" : "Review & send";
    form._total = total; form._lines = lines; form._tbc = tbc;
    saveDraft();
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // Photos
  $("photos").addEventListener("change", function () {
    [].forEach.call(this.files, function (f) {
      if (files.length >= CFG.maxFiles) { alertMsg("You can add up to " + CFG.maxFiles + " photos."); return; }
      if (f.size > CFG.maxMB * 1048576) { alertMsg(f.name + " is over " + CFG.maxMB + "MB, so it can't be added."); return; }
      files.push(f);
    });
    this.value = ""; drawFiles();
  });
  function drawFiles() {
    $("fileList").innerHTML = files.map(function (f, i) { return '<li><span>Photo ' + (i + 1) + ": " + esc(f.name) + '</span><button type="button" data-i="' + i + '" aria-label="Remove ' + esc(f.name) + '">Remove</button></li>'; }).join("");
  }
  $("fileList").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { files.splice(+b.dataset.i, 1); drawFiles(); } });
  function alertMsg(m) { var el = $("pbErr"); el.textContent = m; el.hidden = false; }

  // Draft saving (so nothing is lost if the page is closed)
  function saveDraft() {
    try { var d = {}; [].forEach.call(form.elements, function (el) { if (!el.name || el.type === "file" || el.name === "website") return; if (el.type === "radio") { if (el.checked) d[el.name] = el.value; } else d[el.name] = el.type === "checkbox" ? el.checked : el.value; }); localStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {}
  }
  try {
    var d = JSON.parse(localStorage.getItem(DRAFT) || "null");
    if (d) [].forEach.call(form.elements, function (el) { if (!el.name || !(el.name in d) || el.type === "file") return; if (el.type === "radio") el.checked = el.value === d[el.name]; else if (el.type === "checkbox") el.checked = d[el.name]; else el.value = d[el.name]; });
  } catch (e) {}

  var lastChange = "";
  form.addEventListener("input", function (e) { lastChange = e.target.name; if (e.target.name === "postcode") checkPostcode(); update(); });
  form.addEventListener("change", function (e) { lastChange = e.target.name; update(); });
  form.addEventListener("submit", function (e) { e.preventDefault(); });
  update();
  if (val("postcode")) checkPostcode();
  // Back from Stripe
  var qs = location.search;
  if (/[?&]paid=1/.test(qs)) {
    var sid = (qs.match(/[?&]s=(cs_[A-Za-z0-9_]+)/) || [])[1]; // ask for the thank-you emails straight away
    if (sid && CFG.checkout) fetch(CFG.checkout, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ paidCheck: sid }) }).catch(function () {});
    try { localStorage.removeItem(DRAFT); localStorage.removeItem(DRAFT + "-pending"); } catch (e) {}
    document.querySelector(".pb-builder").hidden = true; $("pbBar").hidden = true;
    $("pbDoneTitle").textContent = "Thank you, your order is confirmed! 💜";
    $("pbDoneText").textContent = "Your payment went through and your receipt is on its way by email. I'll be in touch about collection or delivery, and I'll contact you if I have any questions about your photos.";
    $("pbDone").hidden = false; setTimeout(function () { $("pbDone").scrollIntoView({ block: "center" }); }, 50);
    if (window.gtag) gtag("event", "purchase", { item_category: "Photo biscuits", currency: "GBP" });
  } else if (/[?&]cancelled=1/.test(qs)) {
    alertMsg("Your payment wasn't completed. Your choices are still here, so you can try again. Please add your photos again before you pay.");
  }

  // Checks before sending
  function check() {
    var s = state(), need = [];
    if (s.more && (!s.q || s.q < 54 || s.q % 6)) need.push(["qtyMore", "the number of biscuits (54 or more, in 6s)"]);
    if (s.piping && !val("pipingColour")) need.push(["pipingColour", "your outline colour"]);
    if (s.customBow && !val("bowCustom")) need.push(["bowCustom", "your bow colour"]);
    if (s.method === "delivery" && !val("postcode")) need.push(["postcode", "your delivery postcode"]);
    if (s.method === "delivery" && !val("address")) need.push(["address", "your delivery address"]);
    if (s.method === "post" && !val("address")) need.push(["address", "your postal address"]);
    if (s.method === "collection" && !val("collectTime")) need.push(["collectTime", "your collection time"]);
    if (!val("date")) need.push(["date", "your date"]);
    else if (val("date") < $("date").min) need.push(["date", "a date on or after " + nice($("date").min)]);
    else if (BLOCKED_DAYS[val("date")]) need.push(["date", "another date (I'm closed on " + BLOCKED_DAYS[val("date")] + ")"]);
    if (!files.length) need.push(["photos", "at least one photo"]);
    if (!val("name")) need.push(["name", "your name"]);
    if (!/^\S+@\S+\.\S+$/.test(val("email"))) need.push(["email", "a valid email"]);
    if (val("phone").replace(/\D/g, "").length < 10) need.push(["phone", "your phone number"]);
    if (need.length) { alertMsg("Please add " + need.map(function (n) { return n[1]; }).join(", ") + "."); var f = $(need[0][0]); if (f) f.focus(); return false; }
    $("pbErr").hidden = true; return true;
  }

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (c) { return (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16); });
  }
  function safe(n) { return n.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(-60) || "file"; }
  function shrink(f) {
    return new Promise(function (res) {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 2.5 * 1048576) return res(f);
      var im = new Image(), u = URL.createObjectURL(f);
      im.onload = function () {
        var s = Math.min(1, 2800 / Math.max(im.width, im.height));
        var c = document.createElement("canvas"); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        c.toBlob(function (b) { res(b && b.size < f.size ? new File([b], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f); }, "image/jpeg", 0.9);
      };
      im.onerror = function () { res(f); };
      im.src = u;
    });
  }

  $("pbSend").addEventListener("click", async function () {
    if (form.elements.website.value) return;              // spam trap
    if (Date.now() - started < 5000) return;             // too fast to be a person
    if (!check()) return;
    var btn = this; btn.disabled = true; btn.textContent = "Sending…";
    var s = state(), id = uuid(), uploaded = [], failed = 0;
    for (var i = 0; i < files.length; i++) {
      btn.textContent = "Uploading photo " + (i + 1) + " of " + files.length + "…";
      try {
        var f = await shrink(files[i]), path = id + "/" + (i + 1) + "-" + safe(f.name);
        var r = await fetch(CFG.supabase + "/storage/v1/object/" + CFG.bucket + "/" + path, { method: "POST", headers: { apikey: CFG.key, "Content-Type": f.type || "application/octet-stream", "x-upsert": "false" }, body: f });
        if (!r.ok) throw 0;
        uploaded.push({ path: path, name: files[i].name, label: "Photo " + (i + 1) });
      } catch (e) { failed++; }
    }
    btn.textContent = "Sending…";
    var methodName = { collection: "Collection from Edmonton N9 at " + (val("collectTime") || "time not chosen"), delivery: "Hand delivery to " + val("postcode") + ", " + val("slot"), post: "Royal Mail Tracked 24 (postage & packaging)" }[s.method];
    var total = money(form._total) + (form._tbc.length ? " plus " + form._tbc.join(" and ") + " to confirm" : "");
    var groups = [
      { title: "Photo biscuits", rows: [["Shape", s.shape], ["Quantity", (s.q || "") + " biscuits (6cm)"], ["Fondant base", "White"],
        ["Hand-piped outline", s.piping ? "Yes, " + val("pipingColour") : "No"], ["Pearls", s.pearls ? val("pearlColour") : "No"],
        ["Wrapping", form._lines.filter(function (l) { return /^(White box|Individually)/.test(l[0]); })[0][0]], ["Photo notes", val("photoNotes") || "None"]] },
      { title: "Getting the order", rows: [["Method", methodName], ["Date", nice(val("date"))]].concat(s.method !== "collection" ? [[s.method === "post" ? "Postal address" : "Delivery address", val("address")]] : []).concat(form._deliv ? [["Delivery estimate", "About " + Math.round(form._deliv.miles) + " miles there and back" + (form._deliv.cc ? ", includes Congestion Charge" : "")]] : []) },
      { title: "Price", rows: form._lines.map(function (l) { return [l[0], l[1]]; }).concat([["Total", total]]) },
      { title: "Customer", rows: [["Name", val("name")], ["Email", val("email")], ["Phone", val("phone")], ["Occasion", val("occasion") || "Not given"], ["Allergies or notes", val("notes") || "None"]] }
    ];
    var raw = {}; [].forEach.call(form.elements, function (el) { if (!el.name || el.type === "file" || el.name === "website") return; if (el.type === "radio") { if (el.checked) raw[el.name] = el.value; } else raw[el.name] = el.type === "checkbox" ? el.checked : el.value.trim(); });
    raw.product = "image"; raw.priceTotal = form._total; raw.priceToConfirm = form._tbc;
    var record = { id: id, source: "website", status: "new", name: val("name"), email: val("email"), phone: val("phone"),
      product: "Edible image (photo) biscuits", event: val("occasion"), date_needed: val("date") || null,
      budget: total, answers: groups, files: uploaded, raw: raw };
    raw.buyNow = !!(CFG.checkout && !form._tbc.length); // paid straight away: no enquiry thank-you email
    var saved = false, emailed = false;
    try { var r1 = await fetch(CFG.supabase + "/rest/v1/enquiries", { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(record) }); saved = r1.ok; } catch (e) {}
    if (!saved) try {
      var mail = { _subject: "Bespoke Order Enquiry 🍪 - " + record.name + " (photo biscuits)", _replyto: record.email, _template: "table", _captcha: "false" };
      groups.forEach(function (g) { g.rows.forEach(function (r) { mail[g.title + " · " + r[0]] = r[1]; }); });
      mail["Photos"] = "Not saved (connection problem). Ask the customer to send their photos on Instagram or by email.";
      var r2 = await fetch(CFG.email, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(mail) }); emailed = r2.ok;
    } catch (e) {}
    if (!saved && !emailed) {
      alertMsg("Sorry, your order request couldn't be sent just now. Please try again in a moment, or message me on Instagram @tinasbespoketreats. Your choices are saved on this device.");
      btn.disabled = false; btn.textContent = "Send my order request"; return;
    }
    // Buy now: open Stripe checkout for the exact total (worked out again on the server)
    if (saved && CFG.checkout && !form._tbc.length) {
      btn.textContent = "Opening secure checkout…";
      try { localStorage.setItem(DRAFT + "-pending", id); } catch (e) {}
      try {
        var r3 = await fetch(CFG.checkout, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ answers: groups, id: id, qty: s.q, shape: s.shape, piping: s.piping, pipingColour: val("pipingColour"),
          wrap: s.wrap, method: s.method, postcode: val("postcode"), slot: val("slot"), date: val("date"), name: val("name"), email: val("email") }) });
        var c = await r3.json();
        if (c.url) {
          if (Math.abs((c.total || 0) - form._total) > 0.01) console.warn("Price differs", c.total, form._total);
          if (window.gtag) gtag("event", "begin_checkout", { item_category: "Photo biscuits", value: form._total, currency: "GBP" });
          if (window.top !== window.self) { $("pbErr").innerHTML = '<a href="' + c.url + '" target="_blank" rel="noopener">Continue to secure checkout →</a>'; $("pbErr").hidden = false; btn.textContent = "Checkout opened"; return; }
          window.location.href = c.url; return;
        }
      } catch (e) {}
      $("pbDoneTitle").textContent = "Thank you, your order is in! 💜";
      $("pbDoneText").textContent = "Checkout couldn't open just now, but I've got your order and photos. I'll email you my business bank details to pay by transfer shortly. Your order and date are confirmed once paid in full.";
    }
    if (failed || !saved) { $("pbPhotoWarn").textContent = "Some of your photos couldn't upload. Please send them to me on Instagram (@tinasbespoketreats) and mention your name."; $("pbPhotoWarn").hidden = false; }
    try { localStorage.removeItem(DRAFT); } catch (e) {}
    document.querySelector(".pb-builder").hidden = true; $("pbBar").hidden = true;
    $("pbDone").hidden = false; $("pbDone").focus(); $("pbDone").scrollIntoView({ block: "center" });
    if (window.gtag) gtag("event", "generate_lead", { item_category: "Photo biscuits", value: form._total, currency: "GBP" });
  });
})();
