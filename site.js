// Allergies notice on every page, and beside every Buy now button.
(function () {
  var msg = '<b>Allergies or dietary requirements?</b> Please <a href="/contact/">speak with me before you order</a>, or <a href="/quote/">request a custom order</a> instead.';
  var head = document.querySelector(".site-head");
  if (head && !document.querySelector(".allergy-strip")) {
    var strip = document.createElement("div"); strip.className = "allergy-strip"; strip.setAttribute("role", "note");
    strip.innerHTML = '<div class="wrap"><span class="al-ico" aria-hidden="true">!</span><p>' + msg + '</p></div>';
    head.insertAdjacentElement("afterend", strip);
  }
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
    head.classList.toggle('open', open);
    document.body.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.querySelector('.label').textContent = open ? 'Close' : 'Menu';
  }
  btn.addEventListener('click', function () { setOpen(!head.classList.contains('open')); });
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
