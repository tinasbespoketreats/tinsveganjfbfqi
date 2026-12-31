// Allergies notice at the start of every order form and beside every Buy now button.
(function () {
  var msg = '<b>Allergies or dietary requirements?</b> Please <a href="/contact/">speak with me before you order</a>, or <a href="/quote/">request a custom order</a> instead.';
  // At the start of every order form.
  document.querySelectorAll(".pb-builder").forEach(function (b) {
    if (b.previousElementSibling && b.previousElementSibling.classList.contains("allergy-note")) return;
    var n = document.createElement("p"); n.className = "allergy-note allergy-top"; n.innerHTML = msg;
    b.insertAdjacentElement("beforebegin", n);
  });
  document.querySelectorAll(".pb-summary").forEach(function (box) {
    if (box.querySelector(".allergy-note")) return;
    var n = document.createElement("p"); n.className = "allergy-note"; n.innerHTML = msg;
    var btn = box.querySelector("button.btn.solid, .btn.solid");
    if (btn) btn.insertAdjacentElement("beforebegin", n); else box.appendChild(n);
  });
})();
// Seasonal promos: anything with data-until="YYYY-MM-DD" hides itself after that date (e.g. Valentine's).
(function () {
  var d = new Date(), t = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  document.querySelectorAll("[data-until]").forEach(function (el) { if (t > el.getAttribute("data-until")) el.hidden = true; });
})();
// Tina's Bespoke Treats: menu behaviour (mobile menu button and dropdowns).
(function () {
  var head = document.querySelector('.site-head');
  if (!head) return;
  var btn = head.querySelector('.menu-toggle');
  var drops = head.querySelectorAll('.main-nav details');
  function setOpen(open) {
    var nav = head.querySelector('.main-nav'); if (nav && open) nav.style.top = Math.max(0, Math.round(head.getBoundingClientRect().bottom)) + 'px'; // menu opens right under the header
    head.classList.toggle('open', open);
    document.body.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.querySelector('.label').textContent = open ? 'Close' : 'Menu';
  }
  btn.addEventListener('click', function () { setOpen(!head.classList.contains('open')); });
  // Big screens: hovering a category shows its products; clicking the name opens the category page
  if (matchMedia('(hover: hover) and (min-width: 1321px)').matches) drops.forEach(function (d) {
    var li = d.parentNode, t;
    li.addEventListener('mouseenter', function () { clearTimeout(t); drops.forEach(function (o) { o.open = o === d; }); });
    li.addEventListener('mouseleave', function () { t = setTimeout(function () { d.open = false; }, 220); });
  });
  drops.forEach(function (d) {
    d.addEventListener('toggle', function () {
      if (d.open) drops.forEach(function (o) { if (o !== d) o.open = false; });
    });
  });
  document.addEventListener('click', function (e) {
    if (!head.contains(e.target)) drops.forEach(function (d) { d.open = false; });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { drops.forEach(function (d) { d.open = false; }); setOpen(false); }
  });
  head.querySelectorAll('.main-nav a').forEach(function (a) {
    a.addEventListener('click', function () { drops.forEach(function (d) { d.open = false; }); setOpen(false); });
  });
})();

// Tracking: phone, email, Instagram and quote clicks are sent to Google Analytics once it's installed.
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("a[href]"); if (!a || !window.gtag) return;
  var h = a.getAttribute("href") || "";
  if (h.indexOf("tel:") === 0) gtag("event", "click_to_call", { link_url: h });
  else if (h.indexOf("mailto:") === 0) gtag("event", "click_to_email", { link_url: h });
  else if (/instagram\.com/.test(h)) gtag("event", "click_instagram", { link_url: h });
  else if (/\/quote\//.test(h)) gtag("event", "click_quote", { link_text: (a.textContent || "").trim().slice(0, 60) });
});
