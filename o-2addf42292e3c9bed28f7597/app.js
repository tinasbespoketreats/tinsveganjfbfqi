/* ---------- app ---------- */
(() => {
const app = document.getElementById('app');
const S = {orders: [], expenses: [], db: null, ready: {o: false, e: false}, stale: false, failed: false, year: null, ym: null, q: '', status: 'Active', open: null, dirty: false, downloads: null, uc: null};
const STATUSES = ['Confirmed', 'In progress', 'Ready', 'Completed', 'Cancelled'];
const CATS = ['Packaging', 'Cutters', 'Ingredients', 'Branding materials', 'Marketing ads', 'Business apps / online tools', 'Postage', 'Delivery / petrol', 'Business equipment', 'Card fees (Stripe)', 'Other'];
const catOpts = sel => CATS.concat(sel && !CATS.includes(sel) ? [sel] : []).map(c => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
const UC_TYPE = {Ingredients: 'Goods and materials', Packaging: 'Goods and materials', Equipment: 'Office and equipment costs', Marketing: 'Marketing and advertising', 'Card fees (Stripe)': 'Other business expenses'};
const DRAFT = 'tina-order-draft', EDIT_DRAFT = 'tina-order-edit-', ENQ_DRAFT = 'tina-enq-draft-', MAIL_OK = 'tina-mail-ok';
const getDraft = k => { try { return JSON.parse(localStorage.getItem(k)) || null; } catch (e) { return null; } };
const putDraft = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); return true; } catch (e) { return false; } };
const CAL_ID = '00000000-0000-4000-8000-0000000ca1e0', CAL_LAST = 'tina-cal-synced', PAY_ID = '00000000-0000-4000-8000-0000000a1d00', SHOP_ID = '00000000-0000-4000-8000-000000005409';
const CAL_SCRIPT = "// Tina's Order Book -> Google Calendar and Gmail. Paste all of this into your Apps Script project.\nconst SECRET = '__SECRET__';\nconst CAL_NAME = \"Tina's Orders\";\nconst TZ = 'Europe/London';\n\nfunction doGet() { return out_({ok: true, name: CAL_NAME, mail: true}); }\n\nfunction doPost(e) {\n  let body;\n  try { body = JSON.parse(e.postData.contents); } catch (x) { return out_({ok: false, error: 'bad request'}); }\n  if (body.secret !== SECRET) return out_({ok: false, error: 'wrong secret'});\n  if (body.action === 'ping') return out_({ok: true, mail: true, thread: true, emoji: true, inline: true, pics: true, fresh: true, brand: true, meta: true, stripe: true, stripeKey: !!PropertiesService.getScriptProperties().getProperty('STRIPE_KEY')});\n  if (body.action === 'mail') return mail_(body);\n  if (body.action === 'pic') return pic_(body);\n  if (body.action === 'stripe') return stripe_(body);\n  if (body.action === 'thread') return thread_(body);\n  const lock = LockService.getScriptLock();\n  lock.waitLock(60000);\n  try {\n    const cal = calendar_(), byOrder = {};\n    cal.getEvents(new Date(2020, 0, 1), new Date(2040, 0, 1)).forEach(function (ev) {\n      const id = ev.getTag('tbOrder');\n      if (id) (byOrder[id] = byOrder[id] || []).push(ev);\n    });\n    const seen = {};\n    let changed = 0;\n    (body.orders || []).forEach(function (o) {\n      seen[o.id] = true;\n      const old = byOrder[o.id] || [], events = o.events || [];\n      if (old.length === events.length && old.every(function (ev) { return ev.getTag('tbSig') === o.sig; })) return;\n      old.forEach(function (ev) { ev.deleteEvent(); });\n      events.forEach(function (x) {\n        const start = Utilities.parseDate(x.date + ' ' + x.time, TZ, 'yyyy-MM-dd HH:mm');\n        const ev = cal.createEvent(x.title, start, new Date(start.getTime() + x.mins * 60000), {description: x.details || '', location: x.location || ''});\n        ev.setTag('tbOrder', o.id); ev.setTag('tbSig', o.sig);\n        ev.removeAllReminders();\n        (x.reminders || []).forEach(function (m) { ev.addPopupReminder(m); });\n      });\n      changed++;\n    });\n    if (body.full) Object.keys(byOrder).forEach(function (id) {\n      if (!seen[id]) { byOrder[id].forEach(function (ev) { ev.deleteEvent(); }); changed++; }\n    });\n    return out_({ok: true, changed: changed});\n  } catch (x) {\n    return out_({ok: false, error: String(x && x.message || x)});\n  } finally {\n    lock.releaseLock();\n  }\n}\n\n// Paid Stripe orders (website payment links), so the order book can add them as orders.\n// Needs a Stripe restricted key with \"Checkout Sessions: Read\", saved in Project Settings > Script properties as STRIPE_KEY.\nfunction stripe_(b) {\n  const key = PropertiesService.getScriptProperties().getProperty('STRIPE_KEY');\n  if (!key) return out_({ok: false, error: 'no stripe key'});\n  const since = Math.floor((+b.since || Date.now() - 60 * 86400000) / 1000), out = [];\n  let after = '', more = true, pages = 0;\n  while (more && pages < 5) {\n    const r = UrlFetchApp.fetch('https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete&created[gte]=' + since + '&expand[]=data.line_items' + (after ? '&starting_after=' + after : ''),\n      {headers: {Authorization: 'Bearer ' + key}, muteHttpExceptions: true});\n    const d = JSON.parse(r.getContentText());\n    if (r.getResponseCode() !== 200) return out_({ok: false, error: (d.error && d.error.message) || 'Stripe said no'});\n    (d.data || []).forEach(function (s) {\n      if (s.payment_status !== 'paid') return;\n      const c = s.customer_details || {}, ship = (s.collected_information && s.collected_information.shipping_details) || s.shipping_details || null;\n      const ad = ship && ship.address || {};\n      out.push({id: s.id, created: s.created * 1000, total: (s.amount_total || 0) / 100, shipping: ((s.shipping_cost && s.shipping_cost.amount_total) || 0) / 100,\n        name: c.name || (ship && ship.name) || '', email: c.email || '', phone: c.phone || '', link: s.payment_link || '',\n        address: ship ? [ship.name, ad.line1, ad.line2, ad.city, ad.postal_code].filter(Boolean).join(', ') : '',\n        items: ((s.line_items && s.line_items.data) || []).map(function (l) { return {name: l.description, qty: l.quantity, total: (l.amount_total || 0) / 100}; }),\n        meta: s.metadata || {}, fields: (s.custom_fields || []).map(function (f) { return {label: (f.label && f.label.custom) || f.key, value: (f.text && f.text.value) || (f.dropdown && f.dropdown.value) || (f.numeric && f.numeric.value) || ''}; })});\n    });\n    more = !!d.has_more; after = d.data && d.data.length ? d.data[d.data.length - 1].id : ''; pages++;\n  }\n  return out_({ok: true, sessions: out});\n}\n\nfunction calendar_() {\n  const found = CalendarApp.getCalendarsByName(CAL_NAME)[0];\n  return found || CalendarApp.createCalendar(CAL_NAME, {color: CalendarApp.Color.PINK, timeZone: TZ});\n}\n\n// Sends an email from your Gmail, with any pictures attached.\nfunction mail_(b) {\n  try {\n    const to = String(b.to || '').trim();\n    if (!/^[^\\s@,;]+@[^\\s@,;]+\\.[^\\s@,;]+$/.test(to)) return out_({ok: false, error: 'bad email address'});\n    const files = (b.attachments || []).slice(0, 8).map(function (f) {\n      return Utilities.newBlob(Utilities.base64Decode(f.data), f.type || 'image/jpeg', f.name || 'picture.jpg');\n    });\n    const raw = String(b.body || ''), text = raw.replace(/[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]/g, '');\n    // Pictures show inside the email itself (not just as attachments), so customers see them straight away in Gmail.\n    const inline = {}, imgs = files.map(function (blob, i) { inline['pic' + i] = blob; return '<p><img src=\"cid:pic' + i + '\" alt=\"Picture ' + (i + 1) + '\" style=\"max-width:100%;height:auto;border-radius:8px\"></p>'; }).join('');\n    const opts = {name: \"Tina's Bespoke Treats\", htmlBody: html_(raw, b.title, imgs), inlineImages: inline};\n    let threaded = false;\n    try { const req = latestFrom_(to); if (req) { req.reply(text, opts); threaded = true; } } catch (x) {}\n    if (!threaded) GmailApp.sendEmail(to, String(b.subject || \"Tina's Bespoke Treats\").slice(0, 200), text, opts);\n    return out_({ok: true, sent: true, threaded: threaded});\n  } catch (x) {\n    return out_({ok: false, error: String(x && x.message || x)});\n  }\n}\n\n// Every customer email uses the Tina's Bespoke Treats branded layout (same look as the website emails):\n// cream background, white card, logo at the top, lilac headings, receipt details in a neat box.\n// Emojis and special characters are written as codes so Gmail always shows them correctly.\nfunction enc_(t) {\n  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;')\n    .replace(/[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]|[^\\x00-\\x7F]/g, function (c) { return '&#' + c.codePointAt(0) + ';'; });\n}\nfunction html_(t, title, extra) {\n  // The plain-text footer is replaced by the branded footer (with a proper website link).\n  let body = String(t).replace(/\\r/g, '').replace(/\\n*Tina's Bespoke Treats\\n07960 310180[^\\n]*\\s*$/, '');\n  const P = 'margin:0 0 14px', out = [];\n  body.split(/\\n{2,}/).forEach(function (block) {\n    const lines = block.split('\\n');\n    // A heading in capitals followed by \"Label: value\" lines becomes a receipt box.\n    if (lines.length > 1 && /^[A-Z][A-Z ]{3,}$/.test(lines[0].trim()) && lines.slice(1).every(function (l) { return /^[^:]{1,40}:\\s/.test(l); })) {\n      out.push('<p style=\"margin:22px 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#AD95C0;font-weight:bold\">' + enc_(lines[0].trim()) + '</p>'\n        + '<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#FCF5EF;border-radius:12px;margin:0 0 18px\"><tr><td style=\"padding:12px 16px\">'\n        + '<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#4A3B5C\">'\n        + lines.slice(1).map(function (l) { const i = l.indexOf(':'); return '<tr><td valign=\"top\" style=\"padding:4px 12px 4px 0;width:38%;color:#7D6A90\"><b>' + enc_(l.slice(0, i)) + '</b></td><td valign=\"top\" style=\"padding:4px 0;word-break:break-word\">' + enc_(l.slice(i + 1).trim()) + '</td></tr>'; }).join('')\n        + '</table></td></tr></table>');\n      return;\n    }\n    // Sign-off: \"Speak soon,\\nChristina\" with the name in lilac.\n    if (lines.length === 2 && /^Christina$/.test(lines[1].trim())) {\n      out.push('<p style=\"margin:26px 0 0\">' + enc_(lines[0]) + '<br><span style=\"font-size:20px;color:#AD95C0\">Christina</span><br>Tina&#39;s Bespoke Treats</p>');\n      return;\n    }\n    out.push('<p style=\"' + P + '\">' + lines.map(enc_).join('<br>') + '</p>');\n  });\n  return '<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"color-scheme\" content=\"light\"><style>@media only screen and (max-width:480px){.tbt-card{padding:24px 16px !important}.tbt-h1{font-size:22px !important}}</style></head>'\n    + '<body style=\"margin:0;padding:0;background:#FCF5EF\">'\n    + '<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#FCF5EF\"><tr><td align=\"center\" style=\"padding:28px 12px\">'\n    + '<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:600px;table-layout:fixed\">'\n    + '<tr><td align=\"center\" style=\"padding:0 0 18px\"><img src=\"https://tinasbespoketreats.com/assets/logo.png\" width=\"150\" alt=\"Tina&#39;s Bespoke Treats\" style=\"display:block;width:150px;max-width:60%;height:auto;border:0\"></td></tr>'\n    + '<tr><td class=\"tbt-card\" style=\"background:#FFFFFF;border-radius:18px;padding:34px 30px;font-family:Georgia,\\'Times New Roman\\',serif;color:#4A3B5C;font-size:16px;line-height:1.6\">'\n    + (title ? '<h1 class=\"tbt-h1\" style=\"margin:0 0 18px;font-family:Georgia,\\'Times New Roman\\',serif;font-weight:normal;font-size:26px;line-height:1.25;color:#AD95C0\">' + enc_(title) + '</h1>' : '')\n    + out.join('') + (extra || '')\n    + '</td></tr>'\n    + '<tr><td align=\"center\" style=\"padding:18px 10px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8A7A99\">'\n    + 'Tina&#39;s Bespoke Treats &#183; Bespoke biscuits, handmade in Edmonton, London N9<br>07960 310180 &#183; <a href=\"https://tinasbespoketreats.com\" style=\"color:#8A7A99\">tinasbespoketreats.com</a> &#183; @tinasbespoketreats'\n    + '</td></tr></table></td></tr></table></body></html>';\n}\n\n// The newest email the customer sent you, so your reply follows on in the same chain.\n// Only emails really sent by the customer count: replying to your own website notification\n// (\"Re: New quote request…\") lands in junk folders, because the customer never had that email.\nfunction latestFrom_(to) {\n  const lc = to.toLowerCase();\n  let best = null, when = 0;\n  GmailApp.search('\"' + to + '\" newer_than:365d', 0, 20).forEach(function (t) {\n    t.getMessages().forEach(function (m) {\n      const fr = (m.getFrom() || '').toLowerCase();\n      if (fr.indexOf(lc) >= 0 && m.getDate().getTime() > when) { best = m; when = m.getDate().getTime(); }\n    });\n  });\n  return best;\n}\n\n// Every email to or from this customer in the last year, oldest first.\nfunction thread_(b) {\n  try {\n    const to = String(b.email || '').trim(), lc = to.toLowerCase(), list = [];\n    if (!to) return out_({ok: true, messages: []});\n    GmailApp.search('\"' + to + '\" newer_than:365d', 0, 30).forEach(function (t) {\n      t.getMessages().forEach(function (m) {\n        const fr = (m.getFrom() || '').toLowerCase(), rt = (m.getReplyTo() || '').toLowerCase(), tt = ((m.getTo() || '') + ' ' + (m.getCc() || '')).toLowerCase();\n        if (fr.indexOf(lc) < 0 && rt.indexOf(lc) < 0 && tt.indexOf(lc) < 0) return;\n        list.push({id: m.getId(), at: m.getDate().toISOString(), mine: fr.indexOf(lc) < 0 && rt.indexOf(lc) < 0, subject: m.getSubject(), text: clean_(m.getPlainBody()), files: m.getAttachments().length,\n          pics: m.getAttachments().map(function (f, i) { return {i: i, name: f.getName(), type: f.getContentType(), size: f.getSize()}; }).filter(function (p) { return /^image\\//.test(p.type) && p.size < 10485760; })});\n      });\n    });\n    list.sort(function (x, y) { return x.at < y.at ? -1 : 1; });\n    return out_({ok: true, messages: list.slice(-60)});\n  } catch (x) {\n    return out_({ok: false, error: String(x && x.message || x)});\n  }\n}\n\n// One picture from an email, so the order book can show pictures customers send.\nfunction pic_(b) {\n  try {\n    const f = GmailApp.getMessageById(String(b.id)).getAttachments()[+b.i];\n    if (!f || !/^image\\//.test(f.getContentType())) return out_({ok: false, error: 'not a picture'});\n    return out_({ok: true, type: f.getContentType(), name: f.getName(), data: Utilities.base64Encode(f.getBytes())});\n  } catch (x) {\n    return out_({ok: false, error: String(x && x.message || x)});\n  }\n}\n\nfunction clean_(t) {\n  const out = [];\n  const lines = String(t || '').replace(/\\r/g, '').split('\\n');\n  for (let i = 0; i < lines.length; i++) {\n    const l = lines[i];\n    if (/^On .+wrote:\\s*$/.test(l) || /^-+ ?Original Message/i.test(l) || /^>/.test(l) || (/^From: /.test(l) && out.length)) break;\n    out.push(l);\n  }\n  return out.join('\\n').trim().slice(0, 3000);\n}\n\n// Press Run on this once in the editor so Google asks for every permission it needs (calendar, email, and reaching Stripe). Tick them all.\nfunction setUp() { ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL); calendar_(); GmailApp.getAliases(); UrlFetchApp.fetch('https://api.stripe.com/healthcheck', {muteHttpExceptions: true}); }\n\nfunction out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }\n\n";
const today = () => iso(new Date());
S.ym = today().slice(0, 7); S.year = today().slice(0, 4);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// Reference numbers, worked out automatically (never typed). An enquiry is ENQ- plus the start of its id, the same as in the customer's email.
// An order made from an enquiry keeps that enquiry's reference; a website (Stripe) order uses TBT-, the same as its confirmation email.
const enqRef = e => 'ENQ-' + String(e && e.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
const orderRef = o => { if (!o) return ''; const e = (S.allEnq || S.enquiries || []).find(x => x.order_id === o.id); if (e) return enqRef(e); if (o.enquiryRef) return o.enquiryRef; if (o.stripeId) return 'TBT-' + String(o.stripeId).replace(/^cs_(live|test)_/, '').replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase(); return ''; };
const orderEnq = o => { const en = (S.enquiries || []).find(x => x.order_id === o.id || (o.enquiryId && x.id === o.enquiryId)); return en && (en.files || []).length ? en : null; };
const refTag = r => r ? ` <span class="pill">Ref ${esc(r)}</span>` : '';
const isWeb = o => !!(o && (o.stripeId || o.source === 'Website (Stripe)')), WEB_PILL = '<span class="pill web">Website sale</span>';
const fmt = (s, o = {day: 'numeric', month: 'short', year: 'numeric'}) => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-GB', o) : '';
const toast = m => { const t = document.getElementById('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3200); };
const what = o => o.product ? o.product : o.orderType === 'sample' ? 'Sample box (' + (o.biscuitQty || PRICING.sample.qty) + ' biscuits)' : [o.biscuits && (o.biscuitQty || '?') + ' biscuits', o.cupcakes && (o.cupcakeQty || '?') + ' cupcakes'].filter(Boolean).join(' + ') || 'Items not set';
const dateTab = (s, cls = '') => s ? `<div class="tab ${cls}"><span>${fmt(s, {month: 'short'})}</span><b>${fmt(s, {day: 'numeric'})}</b><span>${fmt(s, {weekday: 'short'})}</span></div>` : '<div class="tab"><b>?</b></div>';
const route = () => (location.hash || '#coming-up').slice(1);
// Each expense on an order, listed under the expenses line in its totals.
const costRows = o => allCosts(o).map(c => `<div class="sub"><span>${esc([c.type, c.item].filter(Boolean).join(' – ') || 'Other')}</span><span>${gbp(P(c.amount))}</span></div>`).join('');
const hasExamples = () => S.orders.some(o => o.example) || S.expenses.some(e => e.example);

function dataNote() {
  if (S.failed) return `<div class="notice bad"><span>Your saved orders can't be reached right now. Reload the page to try again. Nothing new can be saved until they load.</span></div>`;
  if (!S.db) return `<div class="notice bad"><span>You're signed out. Reload the page to sign in again.</span></div>`;
  if (S.stale) return `<div class="notice warn"><span>Still connecting. What you see may be out of date.</span></div>`;
  if (hasExamples()) return `<div class="notice"><span>The orders marked Example are made up to show how this works. They count in the totals until you remove them.</span><button id="clearEx">Remove examples</button></div>`;
  return '';
}

function render() {
  const r = route();
  document.querySelectorAll('nav a').forEach(a => a.dataset.r === (r.startsWith('order-') ? 'orders' : r.startsWith('enquir') ? 'enquiries' : r) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  navBadge();
  if (r === 'new-order' || r === 'edit' || r === 'delivery' || r === 'enquiry-new') return; // forms are drawn once by go()
  if (r === 'enquiries') return viewEnquiries();
  if (r.startsWith('enquiry/')) { const id = r.slice(8); if (S.enqOpen === id && S.enqTyping) return; S.enqOpen = id; return viewEnquiry(); }
  if (r === 'calendar' && app.querySelector('#calPage')?.dataset.on === (S.cal ? '1' : '0')) return;
  if (r === 'orders') viewOrders(); else if (r === 'calendar') viewCalendar(); else if (r === 'money') viewMoney(); else if (r === 'order') viewOrder(); else viewHome();
}

const MAX_IMAGES = 10, signedCache = {};
async function signedUrls(paths) {
  const need = paths.filter(p => !signedCache[p] || signedCache[p].t < Date.now() - 45 * 60000);
  if (need.length) { const m = await TB.signed(need); Object.entries(m).forEach(([p, url]) => signedCache[p] = {url, t: Date.now()}); }
  return Object.fromEntries(paths.filter(p => signedCache[p]).map(p => [p, signedCache[p].url]));
}
async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('image')), 'image/jpeg', .84));
}
function lightbox(url) {
  const d = document.createElement('div'); d.className = 'lightbox'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Image');
  const i = new Image(); i.src = url; i.alt = 'Order image'; const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Close'; d.append(b, i);
  d.onclick = () => d.remove(); document.body.append(d); b.focus();
}

function viewHome() {
  const t = today(), all = S.orders.flatMap(jobs), week = addDays(t, 7), horizon = addDays(t, 45);
  const overdue = all.filter(j => j.date < t && j.kind === 'pay');
  const missed = all.filter(j => j.date < t && j.kind !== 'pay' && j.kind !== 'event');
  const soon = all.filter(j => j.date >= t && j.date <= horizon).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const owed = S.orders.filter(o => o.status !== 'Cancelled').reduce((n, o) => n + sums(o).outstanding, 0);
  const m = month(t.slice(0, 7), S.orders, S.expenses);
  const noMake = S.orders.filter(o => !['Cancelled', 'Completed'].includes(o.status) && !o.makeDate);
  const days = {}; soon.forEach(j => (days[j.date] ||= []).push(j));
  const job = j => `<button class="job" data-open="${esc(j.o.id)}"><span class="pill ${j.kind}">${esc(j.label)}</span><strong>${esc(j.o.customerName)}</strong><span class="muted">${esc(what(j.o))}${j.time ? ' at ' + esc(j.time) : ''}</span>${j.o.example ? '<span class="pill">Example</span>' : ''}${isWeb(j.o) ? WEB_PILL : ''}${j.o.allergies ? `<span class="allergy small">Allergy: ${esc(j.o.allergies)}</span>` : ''}</button>`;
  app.innerHTML = `${dataNote()}${calNote()}
  <div class="stats">
    <div class="stat"><b>${all.filter(j => j.date >= t && j.date <= week && j.kind !== 'event').length}</b><span>Jobs in the next 7 days</span></div>
    <div class="stat"><b>${gbp(owed)}</b><span>Still to be paid to you</span></div>
    <div class="stat"><b class="${m.profit < 0 ? 'neg' : ''}">${gbp(m.profit)}</b><span>Profit for ${fmt(t, {month: 'long'})} so far</span></div>
  </div>
  ${overdue.length ? `<section class="stack"><h2>Payments overdue</h2><div>${overdue.map(j => `<div class="row">${job(j).replace('class="job"', 'class="job" style="width:auto"').replace('pill pay', 'pill over')}<span class="small muted">was due ${fmt(j.date)}</span></div>`).join('')}</div></section>` : ''}
  ${missed.length ? `<div class="notice warn"><span>${missed.length} past job${missed.length > 1 ? 's are' : ' is'} still to tick off. Open the order and tick Order made, or Collected, Delivered or Posted.</span></div>` : ''}
  ${noMake.length ? `<div class="notice warn"><span>${noMake.length} order${noMake.length > 1 ? 's have' : ' has'} no make date, so ${noMake.length > 1 ? 'they' : 'it'} won't appear as a baking day: ${noMake.slice(0, 3).map(o => esc(o.customerName)).join(', ')}.</span></div>` : ''}
  <section><div class="row between" style="margin-bottom:8px"><h2>Coming up</h2><span class="small muted">Next 45 days</span></div>
  ${soon.length ? Object.entries(days).map(([d, js]) => `<div class="day">${dateTab(d, d === t ? 'today' : '')}<div>${js.map(job).join('')}</div></div>`).join('') : `<div class="empty">Nothing in the next 45 days. Add an order and its make day, hand-over and payment date will show here.<br><br><a class="btn" href="#new-order">Add an order</a></div>`}
  </section>`;
}

function viewOrders() {
  const q = S.q.toLowerCase();
  const list = S.orders.filter(o => S.status === 'All' || (S.status === 'Active' ? !['Completed', 'Cancelled'].includes(o.status) : o.status === S.status))
    .filter(o => !q || [o.customerName, o.email, o.instagram, o.phone, o.details, o.colourScheme, o.dietary].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (a.eventDate || '').localeCompare(b.eventDate || ''));
  app.innerHTML = `${dataNote()}<div class="row between"><h2>Orders</h2><a class="btn" href="#new-order">Add an order</a></div>
  <div class="row"><input type="search" id="q" aria-label="Search orders" placeholder="Search name, theme, colour…" value="${esc(S.q)}" style="flex:1 1 200px">
  <select id="fs" aria-label="Show" style="flex:0 1 170px">${['Active', ...STATUSES, 'All'].map(s => `<option ${s === S.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
  <div class="stack" id="list">${list.length ? list.map(o => { const s = sums(o); return `<button class="docket" data-open="${esc(o.id)}">${dateTab(o.eventDate)}<div style="min-width:0"><strong>${esc(o.customerName)}</strong> ${o.example ? '<span class="pill">Example</span>' : ''}${isWeb(o) ? WEB_PILL : ''}<div class="muted small">${esc(what(o))} · ${esc({delivery: 'Hand delivery', post: 'Postage', collection: 'Collection'}[o.fulfilment] || 'Delivery not set')}</div>${o.allergies ? `<div class="allergy small">Allergy: ${esc(o.allergies)}</div>` : ''}</div><div class="sum"><strong>${gbp(s.income)}</strong><br>${s.outstanding ? `<span class="pill pay">${gbp(s.outstanding)} to pay</span>` : '<span class="pill done">Paid</span>'}</div></button>`; }).join('') : `<div class="empty">No orders match. Try "All" or add a new order.</div>`}</div>`;
}

/* Customer emails: a thank-you when an order is paid, and tracking numbers for posted orders (sent from Tina's Gmail through the Google connection) */
const trackUrl = n => 'https://www.royalmail.com/track-your-item#/tracking-results/' + encodeURIComponent(String(n || '').replace(/\s+/g, ''));
const firstOf = o => (o.customerName || '').trim().split(/\s+/)[0] || 'there';
const COLLECT_ADDR = '130 Oaklands Avenue, Edmonton, London N9 7LJ';
const SIGN = "\n\nSpeak soon,\nChristina\nTina's Bespoke Treats\n07960 310180 · tinasbespoketreats.com";
function thanksText(o) {
  const h = handover(o), when = h.date ? fmt(h.date) : '';
  // No times here: Tina arranges collection and delivery times with the customer herself.
  const how = o.fulfilment === 'post' ? (when ? 'Your order will be posted on ' + when + ' by Royal Mail Tracked 24' : 'Your order will be posted by Royal Mail Tracked 24') + ', and I’ll send you an update with your tracking number soon.'
    : o.fulfilment === 'delivery' ? (when ? 'Your order will be hand delivered on ' + when + '.' : 'Your order will be hand delivered on the date we agreed.') + ' I’ll send you an email or text message to confirm the time.'
    : (when ? 'Your order will be ready to collect on ' + when : 'Your order will be ready to collect on the date we agreed') + ' from my registered home kitchen:\n' + COLLECT_ADDR + '\n\nI’ll be in touch to arrange a collection time. If you have a preference, please let me know closer to the time by text or email.\n\nRunning late on the day? Please call or text me on 07960 310180 or email orders@tinasbespoketreats.com. If no one will be in at your preferred time, I can leave your order at the front of the house, under shelter, in a bag, and send you a picture so you know what it looks like and where it is. Just let me know.';
  const ref = orderRef(o), first = realFirst(o);
  return (first ? 'Hi ' + first : 'Hi') + ',\n\nThank you so much for your order! It is greatly appreciated, and I can’t wait to create this for you. 💜\n\nYour payment has been received and your order is now confirmed.\n\nYOUR RECEIPT'
    + (ref ? '\nOrder reference: ' + ref : '') + '\nOrder: ' + what(o) + '\nAmount paid: ' + gbp(sums(o).income) + '\nDate paid: ' + fmt(o.balancePaidDate || today()) + '\n\n' + how
    + '\n\nIf you have any questions, just reply to this email. Thank you for supporting my small business!' + SIGN;
}
function reminderText(o) {
  const first = realFirst(o), ref = orderRef(o);
  return (first ? 'Hi ' + first : 'Hi there') + ',\n\nJust a quick update about your order' + (ref ? ' (' + ref + ')' : '') + '. If you’d like to go ahead, I’ll need to receive full payment to confirm it and secure your date.\n\nYOUR ORDER\nOrder: ' + what(o) + '\nAmount to pay: ' + gbp(sums(o).outstanding)
    + '\n\nIf you need my payment details again or have any questions, just reply to this email. If you’ve already paid, thank you, and please ignore this message.' + SIGN;
}
async function sendReminder(o) {
  if (!S.cal) { toast('Connect Google first (Calendar and email, at the bottom of the Calendar page), so the order book can send emails.'); return; }
  try { await calPost(S.cal, {action: 'mail', to: o.email, subject: "Your Tina's Bespoke Treats order: payment to confirm 💜", title: 'Your order is ready to confirm', body: reminderText(o)});
    await S.db.doc('orders/' + o.id).update({reminderSentAt: today(), updatedAt: new Date().toISOString()}); toast('Payment reminder sent to ' + firstOf(o)); }
  catch (x) { toast("The reminder didn't send. Check your connection and try again."); }
}
function trackingText(o, no) {
  return 'Hi ' + firstOf(o) + ',\n\nGood news, your order is on its way! 📦\n\nIt has been sent by Royal Mail Tracked 24.\nTracking number: ' + no + '\nTrack your parcel: ' + trackUrl(no)
    + '\n\nWhen it arrives, please open it straight away and keep your biscuits somewhere cool and dry, out of the fridge.\n\nI hope you love them!' + SIGN;
}
// Sends the thank-you once per order. Website (Stripe) orders get it too, from 31 Dec 2026, because Stripe's receipt has no collection details. force = Tina pressed the button.
const WEB_THANKS_FROM = '2026-12-31';
// From 31 Dec 2026 9pm the website's checkout script sends the customer's thank-you the moment they pay, so the order book doesn't send a second one.
const WEB_AUTO_FROM = '2026-12-31T21:00:00.000Z';
async function sendThanks(o, force) {
  if (!o || (isWeb(o) && !force) || !o.balancePaid || !o.email || (o.thanksSentAt && !force) || o.example) return;
  if (!S.cal) { toast('Paid. Connect Google (Calendar and email) so thank-you emails send by themselves.'); return; }
  try { await calPost(S.cal, {action: 'mail', to: o.email, subject: "Thank you for your order 💜 Your receipt from Tina's Bespoke Treats", title: 'Thank you for your order', body: thanksText(o)});
    await S.db.doc('orders/' + o.id).update({thanksSentAt: today(), updatedAt: new Date().toISOString()}); toast('Thank-you email sent to ' + firstOf(o)); }
  catch (x) { toast("Paid, but the thank-you email didn't send. Open the order and press Send thank-you email now."); }
}

/* Google review request: goes once per completed order, 5 days after the customer receives it (6 days after posting, as Tracked 24 takes a day) */
const REVIEW_FROM = '2026-12-27';
// The customer's first name, or '' when the order has no real name (an email, an @handle, a business, or the website's stand-in).
function realFirst(o) {
  const n = (o.customerName || '').trim();
  if (!n || /[@\d&_]/.test(n) || /\b(customer|unknown|ltd|limited|company|events?|school|nursery)\b/i.test(n)) return '';
  const f = n.split(/\s+/)[0];
  if (/^(mr|mrs|ms|miss|mx|dr|the|n\/a|none|test)\.?$/i.test(f) || !/^\p{L}[\p{L}'’-]+$/u.test(f)) return '';
  return f[0].toUpperCase() + f.slice(1);
}
const reviewDay = o => { const d = handover(o).date; return d && d >= REVIEW_FROM ? addDays(d, o.fulfilment === 'post' ? 6 : 5) : ''; };
// Completed orders still waiting for their review email. They're handed to the Google script, which sends each one on its day
// (once a day, even when the order book is closed) and tells the order book which have gone.
const reviewWaiting = o => o.status === 'Completed' && !o.example && !!o.email && !o.reviewAskedAt && !!reviewDay(o);
let reviewRun = false, reviewAgain = false;
async function syncReviews() {
  if (reviewRun) { reviewAgain = true; return; }
  if (!S.cal || S.failed) return;
  reviewRun = true;
  try {
    do {
      reviewAgain = false;
      const d = await calPost(S.cal, {action: 'reviews', reviews: S.orders.filter(reviewWaiting).map(o => ({id: o.id, to: o.email.trim(), first: realFirst(o), day: reviewDay(o)}))});
      let n = 0;
      for (const o of S.orders.filter(o => d.sent && d.sent[o.id] && !o.reviewAskedAt)) { const {id, ...rec} = o; await TB.put('orders', id, {...rec, reviewAskedAt: d.sent[id]}); n++; }
      if (n) await load();
    } while (reviewAgain && !S.failed);
  } catch (x) { /* offline: tries again next time */ }
  finally { reviewRun = false; }
}

function viewOrder() {
  const o = S.orders.find(x => x.id === S.open);
  if (!o) { location.hash = '#orders'; return; }
  const s = sums(o), h = handover(o), note = [what(o), o.details, o.colourScheme && 'Colours: ' + o.colourScheme, o.allergies && 'ALLERGIES: ' + o.allergies, o.phone && 'Phone: ' + o.phone].filter(Boolean).join('\n');
  const cal = [o.makeDate && ['Make day', calUrl('🍪 Make: ' + o.customerName + ' (' + what(o) + ')', note, o.makeDate)], oldPostDate(o) && ['Post day', calUrl('Post: ' + o.customerName + ' (' + what(o) + ')', note, o.postDate)], h.date && [h.label === 'Post' ? 'Post day' : h.label, calUrl(h.label + ': ' + o.customerName, note + (o.deliveryAddress ? '\nAddress: ' + o.deliveryAddress : ''), h.date, h.time)], s.outstanding && dueDate(o) && ['Payment due', calUrl('Payment due ' + gbp(s.outstanding) + ': ' + o.customerName, note, dueDate(o))]].filter(Boolean);
  const item = (k, v) => v ? `<div><h3>${k}</h3>${esc(v)}</div>` : '';
  app.innerHTML = `<div class="row between"><div><h2>${esc(o.customerName)} ${isWeb(o) ? WEB_PILL : ''}${refTag(orderRef(o))}</h2><span class="muted">${esc(what(o))} · ${h.date ? ({Deliver: 'Delivery', Post: 'Posting', Collection: 'Collection'}[h.label] || 'Hand over') + ' on ' + fmt(h.date) : 'date not set'}</span></div>
  <div class="row"><label class="lab" for="st">Status</label><select id="st" style="width:auto">${STATUSES.map(x => `<option ${x === o.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
  ${isWeb(o) ? `<div class="notice web"><span><b>Website order.</b> Bought and paid on your website through Stripe${o.balancePaidDate ? ' on ' + fmt(o.balancePaidDate) : ''}. It counts as <b>Website income</b> on the Money page.${o.needsDates ? ' <b>No dates yet:</b> add them for this product on the <a href="#calendar">Calendar</a> page.' : ''}</span></div>` : ''}
  ${o.status !== 'Cancelled' ? `<section class="card progress"><h3>Progress</h3>
    <label class="tick bigtick"><input type="checkbox" id="pMade" ${o.made ? 'checked' : ''}><span><b>Order made</b><span class="hint">Takes the make day off your to-do list. The ${h.label === 'Post' ? 'post day' : h.label === 'Deliver' ? 'delivery' : 'collection'} stays on until you tick it below.</span></span></label>
    <label class="tick bigtick"><input type="checkbox" id="pDone" ${o.handedOver || o.status === 'Completed' ? 'checked' : ''}><span><b>${h.label === 'Post' ? 'Posted' : h.label === 'Deliver' ? 'Delivered' : 'Collected'}</b><span class="hint">Ticking this marks the whole order as Completed.${s.outstanding ? ` You can't complete it until they've paid the ${gbp(s.outstanding)} outstanding.` : ''}</span></span></label>
    <p class="err" id="doneErr" role="alert" hidden></p>
  </section>` : ''}
  ${o.example ? '<div class="notice"><span>This is an example order.</span></div>' : ''}
  ${o.orderType === 'sample' ? `<div class="notice"><span><b>Sample box.</b> If they book a full order, take ${gbp(PRICING.sample.price)} off it.</span></div>` : ''}
  ${o.allergies ? `<div class="notice bad"><span class="allergy">Allergies: ${esc(o.allergies)}</span></div>` : ''}
  <div class="total" id="payBox"><div><span>Treats</span><span>${gbp(s.treats)}</span></div>${sendsOut(o) ? `<div><span>${o.fulfilment === 'post' ? 'Postage' : 'Delivery'}</span><span>${gbp(s.delivery)}</span></div>` : ''}<div class="big"><span>Order income</span><span>${gbp(s.income)}</span></div><div><span>Expenses on this order</span><span>${gbp(s.costs)}</span></div>${costRows(o)}<div><span>Profit</span><span class="${s.profit < 0 ? 'neg' : ''}">${gbp(s.profit)}</span></div><div><span>Deposit received</span><span>${gbp(s.deposit)}</span></div><div class="big"><span>Payment outstanding</span><span>${gbp(s.outstanding)}</span></div></div>
  ${o.balancePaid && o.status !== 'Cancelled' ? `<section class="card"><h3>Thank-you email</h3>${o.thanksSentAt ? `<span>Sent to ${esc(o.email)} on ${fmt(o.thanksSentAt)}${o.thanksAuto ? ', by the website, as soon as they paid' : ''}.</span>` : o.email ? `<span class="hint">${isWeb(o) ? "Your thank-you email goes to them by itself when their website payment comes in." : "Your thank-you email goes to them by itself when you mark the order as paid."}</span><div class="row"><button id="thanksSend">Send thank-you email now</button></div>` : '<span class="hint">Add their email address (Edit order) to send a thank-you email.</span>'}</section>` : ''}
  ${o.status !== 'Cancelled' && !o.example && reviewDay(o) ? `<section class="card"><h3>Google review request</h3><span class="hint">${o.reviewAskedAt ? `Sent to ${esc(o.email)} on ${fmt(o.reviewAskedAt)}.` : !o.email ? 'Add an email address to this order so it can be sent.' : `${o.status === 'Completed' ? 'Goes to them by itself on' : 'Once the order is marked as Completed, it goes to them by itself on'} ${fmt(reviewDay(o) >= today() ? reviewDay(o) : addDays(today(), 1))} (between 10am and 11am).`}</span></section>` : ''}
  ${o.fulfilment === 'post' && o.status !== 'Cancelled' ? `<section class="card" id="trackCard"><h3>Tracking number</h3>${o.trackingSentAt ? `<span>Sent to ${esc(o.email)} on ${fmt(o.trackingSentAt)}: <b>${esc(o.trackingNumber)}</b>. <a href="${trackUrl(o.trackingNumber)}" target="_blank" rel="noopener">Track it</a></span><p class="hint">Need to change it? Type the new number below and send again.</p>` : `<p class="hint">Type the Royal Mail tracking number when you post it. Your customer gets an email with the number and a link to track it, and the order is marked as posted.</p>`}
    <div class="row"><input type="text" id="trackNo" maxlength="40" placeholder="e.g. AB123456789GB" value="${esc(o.trackingSentAt ? '' : o.trackingNumber || '')}" style="flex:1 1 200px;text-transform:uppercase" autocomplete="off"><button class="primary" id="trackSend">${o.trackingSentAt ? 'Send new number' : 'Send tracking to customer'}</button></div>
    <p class="err" id="trackErr" role="alert" hidden></p></section>` : ''}
  ${s.outstanding && o.status !== 'Cancelled' ? `<section class="card"><h3>Payment reminder</h3>${o.email ? `<span class="hint">${o.reminderSentAt ? 'Last reminder sent on ' + fmt(o.reminderSentAt) + '. ' : ''}Sends ${esc(firstOf(o))} a friendly email saying you need full payment (${gbp(s.outstanding)}) to confirm the order.</span><div class="row"><button id="remindSend">${o.reminderSentAt ? 'Send another reminder' : 'Send payment reminder'}</button></div>` : '<span class="hint">Add their email address (Edit order) to send a payment reminder.</span>'}</section>` : ''}
  <div class="row">${s.outstanding ? `<button class="primary" id="paid">Mark balance as paid</button>` : o.balancePaid ? '<button id="unpaid">Undo balance paid</button>' : ''}<button id="edit">Edit order</button></div>
  ${S.cal ? `<section class="card"><h3>Google Calendar</h3><span>${calEvents(o).length ? `This order's ${calEvents(o).map(x => ({make: 'make day', post: 'post day', hand: h.label === 'Deliver' ? 'delivery' : h.label.toLowerCase()})[x.key]).join(', ').replace(/, ([^,]*)$/, ' and $1')} ${calEvents(o).length > 1 ? 'are' : 'is'} in your Google Calendar, with a reminder on the day. Changes you make here update it by themselves.` : o.example ? 'Example orders are not put in your calendar.' : o.status === 'Cancelled' ? 'Cancelled, so it has been taken out of your calendar.' : 'Add a make, post, delivery or collection date and it will go in your calendar.'}</span></section>`
  : `<section class="card"><h3>Add to Google Calendar</h3><div class="row">${cal.length ? cal.map(([l, u]) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('') : '<span class="muted">Add dates to the order to use this.</span>'}</div><a href="#calendar" class="small">Put every order in your calendar automatically, with reminders</a></section>`}
  <section class="card detail">
    ${item('Email', o.email)}${item('Instagram', o.instagram)}${item('Phone', o.phone)}${item('Make on', fmt(o.makeDate))}${item('Post on', fmt(oldPostDate(o)))}${item(h.label === 'Post' ? 'Post on' : h.label === 'Deliver' ? 'Hand delivery' : h.label, [fmt(h.date), h.time].filter(Boolean).join(' at '))}
    ${item(o.fulfilment === 'post' ? 'Postal address' : 'Delivery address', sendsOut(o) && o.deliveryAddress)}${item('Delivery location', o.fulfilment === 'delivery' && o.deliveryLocation)}${o.trackingNumber ? `<div><h3>Tracking number</h3>${esc(o.trackingNumber)}<br><a class="small" href="https://www.royalmail.com/track-your-item#/tracking-results/${encodeURIComponent(o.trackingNumber.replace(/\s+/g, ''))}" target="_blank" rel="noopener">Track on Royal Mail</a></div>` : ''}
    ${item("What's in it", o.productInfo)}${item('Dietary preference', o.dietary)}${item('Colour scheme', o.colourScheme)}${item('Packaging', o.fulfilment === 'post' ? ['Sealed in cellophane for posting', o.windowBox ? 'in a windowed box' : '', !o.windowBox && o.bow === 'with' ? 'with a ' + (o.bowColour || '') + ' bow' : ''].filter(Boolean).join(', ') : o.windowBox ? 'No wrapping, just a windowed box' : [o.cellophane ? 'Wrapped in cellophane' : 'No cellophane', o.bow === 'with' ? 'with a ' + (o.bowColour || '') + ' bow' : o.bow === 'without' ? 'without a bow' : ''].filter(Boolean).join(', '))}
    ${item('Deposit paid on', s.deposit ? fmt(o.depositDate) : '')}${item('Paid in full on', o.balancePaid ? fmt(o.balancePaidDate) : '')}${item('Balance due on', s.outstanding ? fmt(dueDate(o)) : '')}
    <div class="full" style="grid-column:1/-1"><h3>Theme, design and ideas</h3>${esc(o.details) || '<span class="muted">Nothing added.</span>'}</div>
    ${allCosts(o).length ? `<div style="grid-column:1/-1"><h3>Expenses on this order</h3>${allCosts(o).map(c => esc([c.type, c.item].filter(Boolean).join(' – ')) + ': ' + gbp(P(c.amount))).join('\n')}</div>` : ''}
  </section>
  ${(o.images || []).length ? `<section class="card"><h3>Images</h3><div class="thumbs" id="orderImgs"></div></section>` : ''}
  ${(() => { const en = orderEnq(o); return en ? `<section class="card"><h3>Photos from their enquiry (${en.files.length})</h3><div class="thumbs" id="orderEnqImgs"></div><p class="hint"><a href="#enquiry/${esc(en.id)}">Open their enquiry</a></p></section>` : ''; })()}
  <div class="row" id="delrow"><button class="danger" id="del">Delete order</button></div>`;
  const box = app.querySelector('#orderImgs');
  const eBox = app.querySelector('#orderEnqImgs'), en = orderEnq(o);
  if (eBox && en) { const fl = en.files, els = fl.map(f => { const w = document.createElement('div'); w.className = 'thumb'; if (/\.(pdf|svg)$/i.test(f.path)) { const a = document.createElement('a'); a.textContent = f.name || 'File'; a.target = '_blank'; a.rel = 'noopener'; w.append(a); eBox.append(w); return a; } const i = new Image(); i.alt = f.label || 'Customer photo'; i.onclick = () => i.src && lightbox(i.src); w.append(i); eBox.append(w); return i; });
    TB.signedFrom(ENQ_BUCKET, fl.map(f => f.path)).then(m => fl.forEach((f, n) => { if (!m[f.path]) return; if (els[n].tagName === 'A') els[n].href = m[f.path]; else els[n].src = m[f.path]; })).catch(() => toast("Photos couldn't load. Check your connection.")); }
  if (box) { const shown = o.images.map(() => { const w = document.createElement('div'); w.className = 'thumb'; const i = new Image(); i.alt = 'Order image'; i.onclick = () => i.src && lightbox(i.src); w.append(i); box.append(w); return i; });
    signedUrls(o.images).then(m => o.images.forEach((p, n) => { if (m[p]) shown[n].src = m[p]; })).catch(() => toast("Images couldn't load. Check your connection.")); }
  const upd = async (patch, msg) => { try { await S.db.doc('orders/' + o.id).update({...patch, updatedAt: new Date().toISOString()}); toast(msg); calSync([S.orders.find(x => x.id === o.id)]); } catch (e) { toast("That didn't save. Check your connection and try again."); } };
  // An order can't be completed until it's paid: the outstanding balance has to be marked as paid first.
  const notPaid = () => { if (!s.outstanding) return false;
    const msg = `They haven't paid yet (${gbp(s.outstanding)} outstanding). Press "Mark balance as paid" once the money is in, then complete the order.`;
    const er = app.querySelector('#doneErr'); if (er) { er.textContent = msg; er.hidden = false; } else toast(msg);
    const pb = app.querySelector('#payBox'); if (pb) { pb.classList.remove('flash'); void pb.offsetWidth; pb.classList.add('flash'); (app.querySelector('#paid') || pb).scrollIntoView({block: 'center', behavior: 'smooth'}); }
    return true; };
  app.querySelector('#st').onchange = e => (e.target.value === 'Completed' && notPaid()) ? (e.target.value = o.status) : upd({status: e.target.value, ...(e.target.value === 'Completed' ? {made: true, handedOver: true} : ['Confirmed', 'In progress'].includes(e.target.value) ? {handedOver: false} : {})}, 'Status changed to ' + e.target.value);
  const hLabel = h.label === 'Post' ? 'posted' : h.label === 'Deliver' ? 'delivered' : 'collected';
  app.querySelector('#pMade')?.addEventListener('change', async ev => { const on = ev.target.checked;
    await upd({made: on, ...(on && ['Confirmed', 'In progress'].includes(o.status) ? {status: 'Ready'} : !on && o.status === 'Ready' ? {status: 'In progress'} : {})}, on ? 'Marked as made. The ' + (h.label === 'Post' ? 'post day' : h.label === 'Deliver' ? 'delivery' : 'collection') + ' is still on your list.' : 'Marked as not made yet'); viewOrder(); });
  app.querySelector('#pDone')?.addEventListener('change', async ev => { const on = ev.target.checked;
    if (on && notPaid()) { ev.target.checked = false; return; }
    await upd(on ? {made: true, handedOver: true, status: 'Completed'} : {handedOver: false, status: o.made ? 'Ready' : 'In progress'}, on ? 'Marked as ' + hLabel + '. Order completed.' : 'Marked as not ' + hLabel + ' yet'); viewOrder(); });
  if (S.toPay) { S.toPay = false; const pb = app.querySelector('#payBox'); if (pb) { pb.classList.add('flash'); requestAnimationFrame(() => (app.querySelector('#paid') || pb).scrollIntoView({block: 'center'})); } }
  app.querySelector('#paid')?.addEventListener('click', async () => { await upd({balancePaid: true, balancePaidDate: today()}, 'Balance marked as paid'); await sendThanks(S.orders.find(x => x.id === o.id)); viewOrder(); });
  app.querySelector('#remindSend')?.addEventListener('click', async ev => { ev.target.disabled = true; await sendReminder(o); await load(); viewOrder(); });
  app.querySelector('#thanksSend')?.addEventListener('click', async ev => { ev.target.disabled = true; await sendThanks(o, true); viewOrder(); });
  app.querySelector('#trackSend')?.addEventListener('click', async ev => {
    const no = app.querySelector('#trackNo').value.replace(/\s+/g, '').toUpperCase(), er = app.querySelector('#trackErr'), bad = m => { er.textContent = m; er.hidden = false; ev.target.disabled = false; };
    er.hidden = true;
    if (no.length < 8) return bad('Type the tracking number from your Royal Mail receipt.');
    if (!o.email) return bad('This order has no email address. Press Edit order and add it first.');
    if (!S.cal) return bad('Connect Google first (Calendar and email, at the bottom of the page), so the order book can send emails.');
    ev.target.disabled = true; ev.target.textContent = 'Sending…';
    try { await calPost(S.cal, {action: 'mail', to: o.email, subject: "Your Tina's Bespoke Treats order is on its way 📦", title: 'Your order is on its way', body: trackingText(o, no)}); }
    catch (x) { ev.target.textContent = 'Send tracking to customer'; return bad("The email didn't send: " + x.message + '. Check your connection and try again.'); }
    const done = s.outstanding ? {} : {made: true, handedOver: true, status: 'Completed'};
    await upd({trackingNumber: no, trackingSentAt: today(), ...done}, 'Tracking number sent to ' + firstOf(o) + (s.outstanding ? '' : '. Order marked as posted.'));
    viewOrder(); });
  app.querySelector('#unpaid')?.addEventListener('click', () => upd({balancePaid: false, balancePaidDate: ''}, 'Balance marked as unpaid'));
  app.querySelector('#edit').onclick = () => { location.hash = '#edit'; };
  app.querySelector('#del').onclick = () => { document.getElementById('delrow').innerHTML = `<span>Delete this order for good?</span><button class="danger" id="delyes">Yes, delete it</button><button id="delno">Keep it</button>`;
    document.getElementById('delno').onclick = viewOrder;
    document.getElementById('delyes').onclick = async () => { try { await S.db.doc('orders/' + o.id).delete(); TB.removeFiles(o.images || []).catch(() => {}); calSync([{id: o.id, status: 'Cancelled'}]); location.hash = '#orders'; toast('Order deleted'); } catch (e) { toast("That didn't delete. Try again."); } }; };
}

/* ---------- enquiries ---------- */
// Enquiries from the website quote form, plus ones Tina adds herself from Instagram, WhatsApp, email or phone.
const ENQ_BUCKET = 'enquiry-uploads', FROM_ENQ = 'tina-from-enquiry';
const ENQ_STATUS = {new: 'New', replied: 'Replied', quoted: 'Quoted', changed: 'Changed', confirmed: 'Confirmed', lost: 'Lost', past: 'Past'};
const ENQ_OPEN = ['new', 'replied', 'changed', 'quoted'];
const ENQ_SOURCES = {website: 'Website', jotform: 'Jotform', instagram: 'Instagram', whatsapp: 'WhatsApp', email: 'Email', phone: 'Phone', facebook: 'Facebook', 'in-person': 'In person', other: 'Other'};
const ENQ_PRODUCTS = ['Custom biscuits', 'Branded biscuits', 'Edible logo or artwork biscuits', 'Edible image (photo) biscuits', 'Biscuit decorating activity box', 'Something else'];
S.enquiries = []; S.enqFilter = 'Waiting'; S.enqQ = ''; S.enqOpen = null; S.enqMissing = false; S.enqQuoting = null; S.enqTyping = false;
// "Replied" is worked out from your Gmail: you've emailed the customer since their enquiry came in.
const enqSt = e => { const st = e.status && ENQ_STATUS[e.status] ? e.status : 'new'; return st === 'new' && (S.mailInfo[e.id] || {}).mine ? 'replied' : st; };
// What's happened in Gmail since each enquiry: when you last emailed them, and when they last emailed you.
S.mailInfo = (() => { try { return JSON.parse(localStorage.getItem('tina-enq-mail')) || {}; } catch (x) { return {}; } })();
let mailCheckAt = 0, mailBusy = false;
async function checkEnquiryMail() {
  if (!S.cal || mailBusy || Date.now() - mailCheckAt < 120000) return;
  mailBusy = true; mailCheckAt = Date.now();
  try {
    const list = S.enquiries.filter(e => e.email && ENQ_OPEN.includes(e.status && ENQ_STATUS[e.status] ? e.status : 'new') && Date.now() - new Date(e.created_at) < 60 * 86400000);
    for (const e of list) {
      try {
        const d = await calPost(S.cal, {action: 'thread', email: e.email}), from = new Date(e.created_at).getTime() + 15 * 60000;
        const msgs = (d.messages || []).filter(m => new Date(m.at).getTime() > from), mine = msgs.filter(m => m.mine).pop(), theirs = msgs.filter(m => !m.mine).pop();
        S.mailInfo[e.id] = {mine: mine ? mine.at : '', theirs: theirs ? theirs.at : ''};
      } catch (x) { /* try again next time */ }
    }
    try { localStorage.setItem('tina-enq-mail', JSON.stringify(S.mailInfo)); } catch (x) {}
  } finally { mailBusy = false; }
  navBadge(); if (route() === 'enquiries') viewEnquiries();
}
// One short line for the enquiry list: has the customer answered your email?
function mailLine(e) {
  const m = S.mailInfo[e.id]; if (!m || !m.mine) return '';
  if (m.theirs && m.theirs > m.mine) return `<div class="small"><b class="good">✉ They replied ${ago(m.theirs)}</b>. Open it to read their email.</div>`;
  const days = (Date.now() - new Date(m.mine)) / 86400000;
  return days >= 2 ? `<div class="small"><b class="neg">✉ You emailed ${ago(m.mine)}, no answer yet.</b> It may be in their junk: send them a WhatsApp.</div>`
    : `<div class="small muted">✉ You emailed ${ago(m.mine)}. Waiting for their answer.</div>`;
}
const ago = ts => { const d = Math.floor((Date.now() - new Date(ts)) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
const rawOf = e => e.raw || {};
const firstName = e => (e.name || '').trim().split(/\s+/)[0] || 'there';
const enqAddress = r => [r.addr1, r.addr2, r.town, r.postcode && r.postcode.toUpperCase()].filter(Boolean).join(', ');
function enqQty(e) {
  const r = rawOf(e), key = {custom: 'c_qty', branded: 'b_qty', logo: 'l_qty', image: 'i_qty'}[r.product];
  if (key && r[key]) return r[key];
  if (r.product === 'box' && r.x_people && r.x_each) return String(r.x_people * r.x_each);
  return '';
}
async function loadEnquiries() {
  try { S.allEnq = (await TB.query('enquiries?select=*&order=created_at.desc')) || []; S.enquiries = S.allEnq.filter(e => !(e.raw && e.raw.buyNow)); /* Buy now card orders are website sales, not enquiries */ S.enqMissing = false; }
  catch (x) { if (x.status === 401) throw x; S.enqMissing = true; }
  S.enqLoaded = true;
  clearPastEnquiries();
}
// Enquiries whose date has passed are removed automatically (with their photos), unless they became an order.
// e.g. an enquiry for 30 December is removed on 31 December. Confirmed orders are never touched.
async function clearPastEnquiries() {
  const t = today(), old = (S.allEnq || []).filter(e => e.date_needed && String(e.date_needed).slice(0, 10) < t && !e.order_id && e.status !== 'confirmed');
  if (!old.length) return;
  for (const e of old) {
    try {
      await TB.del('enquiries', e.id);
      const paths = (e.files || []).map(f => f && f.path).filter(Boolean);
      if (paths.length) TB.removeFrom(ENQ_BUCKET, paths).catch(() => {});
      S.allEnq = S.allEnq.filter(x => x.id !== e.id); S.enquiries = S.enquiries.filter(x => x.id !== e.id);
    } catch (x) { console.warn('Could not remove past enquiry', e.id, x); }
  }
  if (typeof render === 'function') try { render(); } catch (x) {}
}
async function enqSave(id, patch, msg) {
  try {
    await TB.patchRow('enquiries', id, {...patch, updated_at: new Date().toISOString()});
    const e = S.enquiries.find(x => x.id === id); if (e) Object.assign(e, patch);
    if (msg) toast(msg); navBadge(); return true;
  } catch (x) { toast("That didn't save. Check your connection and try again."); return false; }
}
function navBadge() {
  const a = document.querySelector('nav a[data-r="enquiries"]'); if (!a) return;
  const n = S.enquiries.filter(e => !enqDone(e)).length;
  a.innerHTML = 'Enquiries' + (n ? ` <span class="nbadge" aria-label="${n} waiting">${n}</span>` : '');
}

// ---- Enquiries, kept simple: their form exactly as they sent it, your notes, and one button to make it an order ----
const enqDone = e => !!e.order_id || ['confirmed', 'lost', 'past'].includes(e.status);
// Tina presses "Replied" once she's emailed them back, so she knows it doesn't need looking at again until they answer.
const enqReplied = e => e.status === 'replied';
const HIDE_ROW = /accurate|consent|Agreed to allergy|postage notice/i;
// The value of one answer on their form, by its label (after any changes you've made).
const ansVal = (e, re) => { for (const g of e.answers || []) for (const x of g.rows || []) if (re.test(x[0])) return String(x[1] || '').trim(); return ''; };
// "Sat 19 December 2026" (as the form writes dates) back to 2026-12-19.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function ansDate(v) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = String(v).match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s+(\d{4})/i); if (!m) return '';
  const mo = MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase().slice(0, 3))); if (mo < 0) return '';
  return m[3] + '-' + String(mo + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0');
}

function viewEnquiries() {
  navBadge();
  if (S.enqMissing) { app.innerHTML = `${dataNote()}<h2>Enquiries</h2><div class="notice warn"><span>Enquiries can't be loaded yet. Check your connection and reload the page.</span></div>`; return; }
  if (!['Waiting', 'Done', 'All'].includes(S.enqFilter)) S.enqFilter = 'Waiting';
  const q = S.enqQ.toLowerCase();
  const list = S.enquiries
    .filter(e => S.enqFilter === 'All' || (S.enqFilter === 'Waiting' ? !enqDone(e) : enqDone(e)))
    .filter(e => !q || [e.name, e.email, e.phone, e.product, e.notes, enqRef(e), JSON.stringify(e.answers || '')].join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const waiting = S.enquiries.filter(e => !enqDone(e)).length;
  app.innerHTML = `${dataNote()}<div class="row between"><h2>Enquiries</h2><a class="btn" href="#enquiry-new">Quick add</a></div>
  <div class="row"><input type="search" id="eq" aria-label="Search enquiries" placeholder="Search name, reference, product…" value="${esc(S.enqQ)}" style="flex:1 1 200px">
  <select id="ef" aria-label="Show" style="flex:0 1 190px">${['Waiting', 'Done', 'All'].map(s => `<option ${s === S.enqFilter ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
  <p class="muted small">${waiting ? waiting + ' waiting' : 'Nothing waiting.'}</p>
  <div class="stack" id="elist">${list.length ? list.map(e => `<button class="docket" data-enq="${esc(e.id)}">${dateTab(e.date_needed)}<div style="min-width:0"><strong>${esc(e.name || 'No name')}</strong> ${e.order_id ? '<span class="pill done">Order made</span>' : enqDone(e) ? '<span class="pill">Done</span>' : enqReplied(e) ? '<span class="pill st-replied">Replied · waiting for order confirmation</span>' : '<span class="pill st-new">New</span>'}
      <div class="muted small">${esc(e.product || 'Product not given')} · ${esc(enqRef(e))} · received ${ago(e.created_at)}</div></div></button>`).join('')
    : `<div class="empty">${S.enquiries.length ? 'No enquiries here. Try "All".' : 'No enquiries yet. They appear here by themselves when someone fills in your quote form.'}</div>`}</div>`;
  const qi = app.querySelector('#eq'); qi.oninput = () => { S.enqQ = qi.value; const at = qi.selectionStart; viewEnquiries(); const n = app.querySelector('#eq'); n.focus(); n.setSelectionRange(at, at); };
  app.querySelector('#ef').onchange = ev => { S.enqFilter = ev.target.value; viewEnquiries(); };
}

// The agreed order and price, kept on the enquiry (in its quotes list) until it becomes an order.
const enqConf = e => (e.quotes || []).filter(q => q && q.confirmed).pop() || {};
function viewEnquiry() {
  const e = S.enquiries.find(x => x.id === S.enqOpen);
  if (!e) { if (S.enqLoaded) location.hash = '#enquiries'; else app.innerHTML = '<p class="muted">Loading the enquiry…</p>'; return; }
  S.enqTyping = false;
  const files = e.files || [], linkedOrder = e.order_id && S.orders.find(o => o.id === e.order_id);
  const conf = enqConf(e);
  const allergy = /^yes/i.test(ansVal(e, /^Allergies or dietary/i)) ? [ansVal(e, /^Allergy details/i), ansVal(e, /May contain/i) && "'May contain' okay: " + ansVal(e, /May contain/i)].filter(Boolean).join(' · ') || 'Yes' : '';
  const groups = (e.answers || []).map((g, gi) => ({g, gi, rows: (g.rows || []).map((x, ri) => ({x, ri})).filter(({x}) => !HIDE_ROW.test(x[0]))})).filter(v => v.rows.length);
  app.innerHTML = `<p><a href="#enquiries">&larr; All enquiries</a></p>
  <h2>${esc(e.name || 'No name')}${refTag(enqRef(e))}</h2>
  <p class="muted">${esc(ENQ_SOURCES[e.source] || 'Website')} enquiry, received ${fmt(e.created_at.slice(0, 10))}</p>
  ${allergy ? `<div class="notice bad"><span class="allergy">Allergies: ${esc(allergy)}</span></div>` : ''}
  <div class="row">${linkedOrder ? '<button class="primary big-btn" id="eOrderOpen">Open the order</button>' : '<button class="primary big-btn" id="eOrder">Turn into an order</button>'}</div>
  <p class="err" id="eOrdErr" role="alert" hidden></p>
  ${enqDone(e) ? '' : `<section class="card"><h3>Status</h3>${enqReplied(e)
    ? '<p><span class="pill st-replied">Replied · waiting for order confirmation</span></p><p class="hint">You\'ve replied to them. <button type="button" class="link small" id="eNew">Change back to New</button></p>'
    : '<p><span class="pill st-new">New</span></p><div class="row"><button type="button" class="big-btn" id="eReplied">Replied · waiting for order confirmation</button></div><p class="hint">Press this once you\'ve emailed them back.</p>'}</section>`}
  <section class="card"><h3>The confirmed order</h3><p class="hint">Fill this in once you've agreed the order. "Turn into an order" uses it.</p>
    <label class="lab" for="eConf" style="display:block;margin:10px 0 4px">What they're ordering</label><textarea id="eConf" rows="3" style="width:100%" placeholder="e.g. 24 pink and gold teddy bear biscuits, individually wrapped">${esc(conf.order || '')}</textarea>
    <label class="lab" for="ePrice" style="display:block;margin:12px 0 4px">Price £ <span class="muted">(optional)</span></label><input id="ePrice" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 45" value="${esc(conf.price || '')}" style="max-width:180px">
    <span class="hint" id="eConfSaved"></span></section>
  <section class="card"><h3>Their enquiry</h3><p class="hint">Tap any answer to change it.</p>
    ${groups.map(({g, gi, rows}) => `<div class="ans-group"><h4>${esc(g.title === 'Check and send' ? 'Other details' : g.title)}</h4><dl>${rows.map(({x, ri}) => `<dt>${esc(x[0])}</dt><dd><button type="button" class="ansedit" data-g="${gi}" data-r="${ri}" title="Tap to change">${esc(x[1] || '—')}</button></dd>`).join('')}</dl></div>`).join('') || '<p class="muted">No details.</p>'}
  </section>
  ${files.length ? `<section class="card"><h3>Photos and files (${files.length})</h3><div class="thumbs" id="eImgs"></div></section>` : ''}
  <section class="card"><h3>Your notes</h3><textarea id="eNotes" rows="5" placeholder="Type anything you need to remember">${esc(e.notes || '')}</textarea><span class="hint" id="eNoteSaved"></span></section>
  <div class="row" id="edelrow"><button class="link small" id="eDel">Delete this enquiry</button></div>`;

  const box = app.querySelector('#eImgs');
  if (box) {
    const els = files.map(f => { const w = document.createElement('div'); w.className = 'thumb'; if (/\.(pdf|svg)$/i.test(f.path)) { const a = document.createElement('a'); a.textContent = f.name || 'File'; a.target = '_blank'; a.rel = 'noopener'; w.append(a); box.append(w); return a; } const i = new Image(); i.alt = f.label || 'Customer photo'; i.onclick = () => i.src && lightbox(i.src); w.append(i); box.append(w); return i; });
    TB.signedFrom(ENQ_BUCKET, files.map(f => f.path)).then(m => files.forEach((f, n) => { if (!m[f.path]) return; if (els[n].tagName === 'A') els[n].href = m[f.path]; else els[n].src = m[f.path]; })).catch(() => toast("Photos couldn't load. Check your connection."));
  }

  // Tap an answer to change it. It saves when you press Save (or Enter).
  app.querySelectorAll('.ansedit').forEach(b => b.onclick = () => {
    const gi = +b.dataset.g, ri = +b.dataset.r, row = e.answers[gi].rows[ri], dd = b.parentElement;
    S.enqTyping = true;
    dd.innerHTML = `<textarea rows="${Math.min(6, Math.max(1, Math.ceil(String(row[1] || '').length / 40)))}" aria-label="${esc(row[0])}">${esc(row[1] || '')}</textarea><div class="row"><button type="button" class="primary">Save</button><button type="button">Cancel</button></div>`;
    const ta = dd.querySelector('textarea'), [ok, no] = dd.querySelectorAll('button'); ta.focus();
    const save = async () => {
      const v = ta.value.trim(); if (v === String(row[1] || '').trim()) return viewEnquiry();
      const answers = JSON.parse(JSON.stringify(e.answers)); answers[gi].rows[ri] = [row[0], v];
      const patch = {answers}, L = row[0];
      if (L === 'Name') patch.name = v; else if (L === 'Email') patch.email = v || null; else if (L === 'Phone') patch.phone = v || null;
      else if (L === 'Date needed') patch.date_needed = ansDate(v) || null; else if (L === 'Product') patch.product = v;
      if (await enqSave(e.id, patch, 'Changed')) viewEnquiry();
    };
    ok.onclick = save; no.onclick = viewEnquiry;
    ta.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); save(); } if (ev.key === 'Escape') viewEnquiry(); };
  });

  const confEl = app.querySelector('#eConf'), priceEl = app.querySelector('#ePrice'); let confTimer;
  const saveConf = async () => { clearTimeout(confTimer); const c = {confirmed: true, order: confEl.value.trim(), price: priceEl.value === '' ? '' : String(+priceEl.value)};
    const old = enqConf(e); if ((old.order || '') === c.order && String(old.price || '') === c.price) return;
    if (await enqSave(e.id, {quotes: [...(e.quotes || []).filter(q => !(q && q.confirmed)), c]})) { const s = app.querySelector('#eConfSaved'); if (s) s.textContent = 'Saved'; } };
  [confEl, priceEl].forEach(el => { el.oninput = () => { S.enqTyping = true; const s = app.querySelector('#eConfSaved'); if (s) s.textContent = ''; clearTimeout(confTimer); confTimer = setTimeout(saveConf, 1000); }; el.onchange = saveConf; });
  const notes = app.querySelector('#eNotes'); let noteTimer;
  const saveNotes = async () => { clearTimeout(noteTimer); if (await enqSave(e.id, {notes: notes.value})) { const s = app.querySelector('#eNoteSaved'); if (s) s.textContent = 'Notes saved'; } };
  notes.oninput = () => { S.enqTyping = true; const s = app.querySelector('#eNoteSaved'); if (s) s.textContent = ''; clearTimeout(noteTimer); noteTimer = setTimeout(saveNotes, 1000); };
  notes.onchange = saveNotes;

  app.querySelector('#eReplied')?.addEventListener('click', async () => { if (await enqSave(e.id, {status: 'replied'}, 'Marked as replied')) viewEnquiry(); });
  app.querySelector('#eNew')?.addEventListener('click', async () => { if (await enqSave(e.id, {status: 'new'}, 'Changed back to New')) viewEnquiry(); });
  app.querySelector('#eOrderOpen')?.addEventListener('click', () => { S.open = e.order_id; location.hash = '#order'; });
  // Turn into an order: everything on their form goes straight into a new order, with the same reference. Nothing to retype.
  app.querySelector('#eOrder')?.addEventListener('click', async ev => {
    const btn = ev.target, err = app.querySelector('#eOrdErr');
    if (!S.db || S.failed) { err.textContent = "This can't save right now. Check your connection and try again."; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Making the order…'; err.hidden = true;
    const a = re => ansVal(e, re), r = rawOf(e);
    const how = a(/^How they'll receive it/i).toLowerCase();
    const ful = /collect/.test(how) ? 'collection' : /post/.test(how) ? 'post' : /deliver/.test(how) ? 'delivery' : ({collect: 'collection', post: 'post', deliver: 'delivery'}[r.receive] || '');
    const product = a(/^Product$/i) || e.product || '', qty = a(/^Quantity$/i) || enqQty(e);
    const wrapped = a(/^Individually wrapped/i);
    const lines = (e.answers || []).map(g => (g.rows || []).filter(x => !HIDE_ROW.test(x[0]) && !/^(Name|Email|Phone)$/.test(x[0])).map(x => x[0] + ': ' + x[1]).join('\n')).filter(Boolean).join('\n');
    await saveConf(); const c = enqConf(e), agreed = (c.order || '').trim();
    const now = new Date().toISOString(), id = crypto.randomUUID();
    const order = {
      customerName: a(/^Name$/) || e.name || 'Customer', email: a(/^Email$/) || e.email || '', phone: a(/^Phone$/) || e.phone || '', instagram: a(/^Instagram$/i),
      eventDate: ansDate(a(/^Date needed/i)) || e.date_needed || '',
      product: agreed ? agreed.split('\n')[0].slice(0, 90) : (qty && product ? qty + ' × ' + product : product), biscuits: true, biscuitQty: qty, price: c.price || '',
      details: agreed ? agreed + '\n\n(From enquiry ' + enqRef(e) + '. Their full form' + (files.length ? ' and photos are' : ' is') + ' on the enquiry.)' : ['From enquiry ' + enqRef(e) + (files.length ? ' (their photos are on the enquiry)' : '') + '.', lines, e.notes ? 'My notes: ' + e.notes : ''].filter(Boolean).join('\n'),
      colourScheme: a(/^(Colours|Preferred icing colours)$/i), allergies: allergy,
      cellophane: /^yes/i.test(wrapped), windowBox: /^no/i.test(wrapped),
      fulfilment: ful, deliveryFee: '', deliveryAddress: ful === 'post' || ful === 'delivery' ? [a(/^Address line 1/i), a(/^Address line 2/i), a(/^Town or city/i), a(/^Postcode/i).toUpperCase()].filter(Boolean).join(', ') : '',
      deliveryDate: ful === 'delivery' ? ansDate(a(/^Delivery date/i)) : '', collectionDate: ful === 'collection' ? ansDate(a(/^Collection date/i)) : '',
      collectionTime: ful === 'collection' ? a(/^Collection time/i) : '', enquiryId: e.id, enquiryRef: enqRef(e),
      images: [], status: 'Confirmed', createdAt: now, updatedAt: now};
    try {
      await TB.put('orders', id, order);
      await enqSave(e.id, {order_id: id, status: 'confirmed'});
      await load(); S.open = id; location.hash = '#order';
      toast('Order made. Press Edit to add the price.');
      calSync(S.orders.filter(o => o.id === id));
    } catch (x) { btn.disabled = false; btn.textContent = 'Turn into an order'; err.textContent = "The order wasn't made. Check your connection and try again."; err.hidden = false; }
  });

  app.querySelector('#eDel').onclick = () => { app.querySelector('#edelrow').innerHTML = `<span>Delete this enquiry and its photos for good?</span><button class="danger" id="edelyes">Yes, delete it</button><button id="edelno">Keep it</button>`;
    app.querySelector('#edelno').onclick = viewEnquiry;
    app.querySelector('#edelyes').onclick = async () => { try { await TB.del('enquiries', e.id); TB.removeFrom(ENQ_BUCKET, files.map(f => f.path)).catch(() => {}); S.enquiries = S.enquiries.filter(x => x.id !== e.id); location.hash = '#enquiries'; toast('Enquiry deleted'); } catch (x) { toast("That didn't delete. Try again."); } }; };
}

function enqMessage(e) {
  const qs = e.quotes || [], q = qs.filter(x => x.accepted).pop() || qs[qs.length - 1], when = e.date_needed ? ' for ' + fmt(e.date_needed, {day: 'numeric', month: 'long'}) : '';
  const sign = '\n\nChristina\nTina\'s Bespoke Treats';
  if (!q) return `Hi ${firstName(e)},\n\nThank you so much for your enquiry${when}! I'm looking through your details now and will send you a personalised quote very soon.${sign}`;
  return `Hi ${firstName(e)},\n\nThank you for your enquiry${when}! Here is your personalised quote:\n\n${q.includes}\n\nTotal: ${gbp(P(q.price))}${P(q.delivery) ? ' (including ' + gbp(P(q.delivery)) + ' delivery)' : ''}${q.note ? '\n\n' + q.note : ''}\n\nFull payment of ${gbp(P(q.price))} confirms your order and secures your date.${S.payImage ? ' My payment details are in the picture attached.' : ''} Just let me know if you'd like to go ahead, or if you'd like to change anything and I'll update your quote.${sign}`;
}
const waNumber = p => { let d = String(p || '').replace(/[^\d+]/g, ''); if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '44' + d.slice(1); return d.length >= 10 ? d : ''; };

function viewEnquiryNew() {
  const pics = [];
  app.innerHTML = `<p><a href="#enquiries">&larr; All enquiries</a></p><h2>Quick add an enquiry</h2>
  <p class="hint">For enquiries from Instagram, WhatsApp, email or phone. Paste their message and add screenshots, so everything is in one place.</p>
  <form id="nf" class="grid" novalidate>
    ${field('nName', '', 'Customer name')}
    <div class="f"><label for="nSrc">How did they get in touch?</label><select id="nSrc">${Object.entries(ENQ_SOURCES).filter(([k]) => k !== 'website').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    ${field('nInsta', '', 'Instagram name (optional)')}${field('nPhone', '', 'Phone or WhatsApp number (optional)', 'tel')}${field('nEmail', '', 'Email (optional)', 'email')}
    <div class="f"><label for="nProd">What do they want?</label><select id="nProd">${ENQ_PRODUCTS.map(p => `<option>${p}</option>`).join('')}</select></div>
    ${field('nDate', '', 'Date they need it (optional)', 'date')}${field('nQty', '', 'How many (optional)', 'number')}
    <div class="f" style="grid-column:1/-1"><label for="nMsg">Their message</label><textarea id="nMsg" rows="6" placeholder="Paste or type what they asked for"></textarea></div>
    <div class="f" style="grid-column:1/-1"><span class="lbl">Screenshots or inspiration photos (optional)</span><div class="row"><label class="btn" for="nPick" tabindex="0">Add photos</label><input type="file" id="nPick" accept="image/*" multiple hidden><span class="muted small" id="nCount"></span></div><div class="thumbs" id="nThumbs"></div></div>
    <p class="err" id="nErr" role="alert" hidden></p>
    <div class="row"><button class="primary" type="submit" id="nSave">Save enquiry</button><a class="btn" href="#enquiries">Cancel</a></div>
  </form>`;
  const pick = app.querySelector('#nPick'), th = app.querySelector('#nThumbs');
  const draw = () => { th.innerHTML = ''; pics.forEach((f, i) => { const w = document.createElement('div'); w.className = 'thumb'; const im = new Image(); im.src = URL.createObjectURL(f); im.alt = ''; const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.className = 'qx'; x.setAttribute('aria-label', 'Remove photo'); x.onclick = () => { pics.splice(i, 1); draw(); }; w.append(im, x); th.append(w); }); app.querySelector('#nCount').textContent = pics.length ? pics.length + ' added' : ''; };
  pick.onchange = () => { [...pick.files].slice(0, 10 - pics.length).forEach(f => pics.push(f)); pick.value = ''; draw(); };
  app.querySelector('#nf').onsubmit = async ev => {
    ev.preventDefault();
    const v = id => app.querySelector('#' + id).value.trim(), err = app.querySelector('#nErr'), btn = app.querySelector('#nSave');
    if (!v('nName')) { err.textContent = "Add the customer's name."; err.hidden = false; return; }
    if (!S.db || S.failed) { err.textContent = "This can't save right now. Check your connection."; err.hidden = false; return; }
    btn.disabled = true; err.hidden = true;
    const id = crypto.randomUUID(), files = [];
    try {
      for (let i = 0; i < pics.length; i++) { btn.textContent = `Uploading photo ${i + 1} of ${pics.length}…`; const blob = await shrink(pics[i]); const path = `${id}/${i + 1}.jpg`; await TB.uploadTo(ENQ_BUCKET, path, blob); files.push({path, name: pics[i].name, label: 'Screenshot'}); }
      const src = v('nSrc'), rows = [['How they got in touch', ENQ_SOURCES[src]], v('nInsta') && ['Instagram', v('nInsta')], v('nQty') && ['Quantity', v('nQty')], v('nMsg') && ['Message', v('nMsg')]].filter(Boolean);
      await TB.insertRow('enquiries', {id, source: src, status: 'new', name: v('nName'), email: v('nEmail') || null, phone: v('nPhone') || null, product: v('nProd'), date_needed: v('nDate') || null, event: '', answers: [{title: 'Their enquiry', rows}], files, raw: {product: {'Custom biscuits': 'custom', 'Branded biscuits': 'branded', 'Edible logo or artwork biscuits': 'logo', 'Edible image (photo) biscuits': 'image', 'Biscuit decorating activity box': 'box'}[v('nProd')] || '', c_qty: v('nQty'), b_qty: v('nQty'), l_qty: v('nQty'), i_qty: v('nQty')}, quotes: []});
      await loadEnquiries(); S.enqOpen = id; toast('Enquiry saved'); location.hash = '#enquiry/' + id;
    } catch (x) { btn.disabled = false; btn.textContent = 'Save enquiry'; err.textContent = "That didn't save. Check your connection and press Save again."; err.hidden = false; }
  };
}


/* delivery price: what to charge for a hand delivery */
S.pd = {postcode: '', miles: '', driveMins: '', extraMins: '', congestion: false, petrol: PRICING.car.petrol, mpg: PRICING.car.mpg};
S.delFill = null;
const CAR = 'tina-car';
try { const c = JSON.parse(localStorage.getItem(CAR)) || {}; if (c.petrol > 0) S.pd.petrol = c.petrol; if (c.mpg > 0) S.pd.mpg = c.mpg; } catch (e) {}
const homeAt = {};
const PICS = new Map();
async function postcodeAt(p) {
  const r = await fetch('https://api.postcodes.io/postcodes/' + encodeURIComponent(p.replace(/\s+/g, '')));
  if (r.status === 404) { const e = new Error('not found'); e.code = 'nf'; throw e; }
  if (!r.ok) throw new Error('lookup');
  const d = (await r.json()).result; return {lat: d.latitude, lon: d.longitude, postcode: d.postcode};
}
// Find somewhere from a full postcode, the first half of one (e.g. E17), a town or area (e.g. Walthamstow), or an address with any of these in it.
const FULL_PC = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i, OUT_PC = /\b([A-Z]{1,2}\d[A-Z\d]?)(?:\s*\d[A-Z]?)?\s*$|^\s*([A-Z]{1,2}\d[A-Z\d]?)\b/i;
async function getJson(url) { const r = await fetch(url); if (r.status === 404) return null; if (!r.ok) throw new Error('lookup'); return (await r.json()).result; }
async function placeAt(text) {
  const t = text.trim(), full = t.match(FULL_PC);
  if (full) { try { return {...await postcodeAt(full[1] + full[2]), exact: true}; } catch (e) { if (e.code !== 'nf') throw e; } }
  const out = t.match(OUT_PC), oc = out && (out[1] || out[2]).toUpperCase();
  if (oc) { const d = await getJson('https://api.postcodes.io/outcodes/' + encodeURIComponent(oc)); if (d && d.latitude) return {lat: d.latitude, lon: d.longitude, postcode: d.outcode, exact: false}; }
  for (const part of [t, ...t.split(',').map(x => x.trim()).reverse()].filter(Boolean)) {
    const list = await getJson('https://api.postcodes.io/places?limit=10&q=' + encodeURIComponent(part.replace(/[^\w\s'-]/g, ' ').trim()));
    const ok = (list || []).filter(x => x.latitude), hit = ok.find(x => (x.name_1 || '').toLowerCase() === part.toLowerCase()) || ok[0];
    if (hit) return {lat: hit.latitude, lon: hit.longitude, postcode: hit.name_1 + (hit.county_unitary || hit.district_borough ? ', ' + (hit.county_unitary || hit.district_borough) : ''), exact: false};
  }
  const e = new Error('not found'); e.code = 'nf'; throw e;
}
const mapsUrl = pc => 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(PRICING.car.home) + '&destination=' + encodeURIComponent(PRICING.car.home) + '&waypoints=' + encodeURIComponent(pc);
function viewDelivery() {
  const q = S.pd, c = PRICING.car, enq = S.enqQuoting && S.enquiries.find(x => x.id === S.enqQuoting);
  app.innerHTML = `${enq ? `<p><a href="#enquiry/${esc(enq.id)}">&larr; Back to ${esc(enq.name || 'the enquiry')}</a></p>` : ''}<h2>Delivery price</h2>
  <p class="hint">Work out what to charge for a hand delivery. Type a postcode, part of one, or a town, and press <b>Work out miles</b>. The answer appears underneath.</p>
  <form id="df" novalidate>
  <fieldset><legend>Where to</legend>
    <div class="full qcar">
      <div class="f"><label for="qpc">Postcode, part of one, or town</label><div class="row" style="flex-wrap:nowrap"><input type="text" id="qpc" autocomplete="off" placeholder="e.g. E17, Walthamstow or EN1 3PL" value="${esc(q.postcode)}" style="flex:1 1 auto"><button type="button" id="qfind">Work out miles</button></div><span class="hint">You don't need the full postcode or address. The first half of a postcode (like E17) or a town or area (like Walthamstow) is enough.</span></div>
      <p class="err" id="qcarErr" role="alert" hidden></p>
      <div class="f"><label for="qmiles">Miles there and back</label><input type="number" id="qmiles" min="0" step="0.1" inputmode="decimal" value="${esc(q.miles)}"><span class="hint" id="qmhint">From ${esc(c.home)} to the customer and back. You can type your own miles.</span></div>
      <div class="f"><label for="qmins">Minutes driving there</label><input type="number" id="qmins" min="0" step="1" inputmode="numeric" value="${esc(q.driveMins)}"><span class="hint">One way only. You can type your own time.</span></div>
      <div class="f"><label for="qextra">Extra minutes for traffic</label><input type="number" id="qextra" min="0" step="5" inputmode="numeric" placeholder="0" value="${esc(q.extraMins)}"><span class="hint">Add time for busy areas, rush hour or roadworks.</span></div>
      <label class="tick full"><input type="checkbox" id="qcc" ${q.congestion ? 'checked' : ''}>Add the London Congestion Charge (${gbp(c.congestion)}). Weekdays 7am to 6pm, weekends and bank holidays 12pm to 6pm.</label>
    </div>
  </fieldset>
  <details class="howto"><summary>Your car (for the petrol cost)</summary><div class="qcar">
    <div class="f"><label for="qpetrol">Petrol price per litre</label><div class="money"><input type="number" id="qpetrol" min="0" step="0.01" inputmode="decimal" value="${(q.petrol / 100).toFixed(2)}"></div></div>
    <div class="f"><label for="qmpg">Miles per gallon</label><input type="number" id="qmpg" min="1" step="1" inputmode="numeric" value="${esc(q.mpg)}"><span class="hint">Remembered on this device.</span></div>
  </div></details>
  </form>
  <div id="dres" class="stack"></div>`;
  showDelivery();
  const f = app.querySelector('#df');
  f.addEventListener('input', e => {
    q.postcode = f.querySelector('#qpc').value; q.miles = f.querySelector('#qmiles').value; q.driveMins = f.querySelector('#qmins').value; q.extraMins = f.querySelector('#qextra').value; q.congestion = f.querySelector('#qcc').checked;
    const pt = Math.round(parseFloat(f.querySelector('#qpetrol').value) * 100), mg = parseFloat(f.querySelector('#qmpg').value);
    q.petrol = pt > 0 ? pt : c.petrol; q.mpg = mg > 0 ? mg : c.mpg;
    if (e.target.id === 'qpetrol' || e.target.id === 'qmpg') { try { localStorage.setItem(CAR, JSON.stringify({petrol: q.petrol, mpg: q.mpg})); } catch (x) {} }
    showDelivery(); });
  f.addEventListener('change', e => { if (e.target.type === 'checkbox') f.dispatchEvent(new Event('input')); });
  const findMiles = async () => {
    const err = f.querySelector('#qcarErr'), btn = f.querySelector('#qfind'), pc = f.querySelector('#qpc').value.trim(); err.hidden = true;
    if (!pc) { err.textContent = 'Type a postcode, part of one, or a town first.'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Working it out…';
    try {
      homeAt.v ||= await postcodeAt(c.home);
      const dest = await placeAt(pc), miles = roundTripMiles(homeAt.v, dest), inZone = inCongestionZone(dest);
      f.querySelector('#qpc').value = dest.postcode; f.querySelector('#qmiles').value = miles;
      f.querySelector('#qmins').value = driveMinsThere(homeAt.v, dest); f.querySelector('#qcc').checked = inZone;
      f.querySelector('#qmhint').innerHTML = `About ${miles} miles from ${esc(c.home)} to ${esc(dest.postcode)} and back.${dest.exact ? '' : ' <b>Worked out to the middle of this area</b>, so it\'s a close estimate. That\'s fine for a quote.'} <a href="${esc(mapsUrl(dest.exact ? dest.postcode : dest.postcode + ', UK'))}" target="_blank" rel="noopener">Check the route on Google Maps</a> and type the exact miles and minutes if you like.${inZone ? ' <b>This address is in the Congestion Charge zone</b>, so the charge has been ticked. Untick it if you deliver outside charging hours.' : ''}`;
      f.dispatchEvent(new Event('input'));
    } catch (x) { err.textContent = x.code === 'nf' ? "That place wasn't found. Check the spelling, or try the first half of the postcode (like E17)." : "The miles couldn't be worked out. Check your connection, or type the miles yourself."; err.hidden = false; }
    btn.disabled = false; btn.textContent = 'Work out miles';
  };
  f.querySelector('#qfind').onclick = findMiles;
  f.querySelector('#qpc').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); findMiles(); } });
  if (q.postcode && !q.miles) findMiles();
}
function showDelivery() {
  const q = S.pd, c = PRICING.car, out = app.querySelector('#dres'), key = JSON.stringify(q); if (!out || out.dataset.key === key) return; out.dataset.key = key;
  const r = deliveryPrice(q), enq = S.enqQuoting && S.enquiries.find(x => x.id === S.enqQuoting);
  if (!r.miles) { out.innerHTML = `<div class="empty">Type a postcode, part of one, or a town and press <b>Work out miles</b>, or type the miles yourself.</div>`; return; }
  const row = (k, v, cls = '') => `<div class="${cls}"><span>${k}</span><span>${v}</span></div>`;
  const pence = p => (p / 100).toFixed(2);
  out.innerHTML = `<section class="answer" aria-label="The answer">
    <div class="ans-main"><span>Charge the customer for delivery</span><b id="ansCharge">${gbp(r.total)}</b></div>
    <div class="ans-row"><span>Driving time there</span><b>${r.mins} mins</b></div>
    <div class="ans-row"><span>Miles there and back</span><b>${r.miles}</b></div>
    <div class="ans-row"><span>Petrol costs you about</span><b>${gbp(r.cost)}</b></div>
    <div class="ans-row keep"><span>You keep</span><b class="${r.keep < 0 ? 'neg' : ''}">${gbp(r.keep)}</b></div>
  </section>
  <div class="row">${enq ? `<button class="primary big-btn" id="dUse" type="button">Add ${gbp(r.total)} delivery to ${esc(firstName(enq))}'s quote</button>` : ''}<button class="${enq ? '' : 'primary '}big-btn" id="dOrder" type="button">Start an order with this delivery</button></div>
  <details class="howto"><summary>Show how this was worked out</summary><div class="total">
    ${row(`Drive there: ${r.mins} mins${r.extra ? ' (including ' + r.extra + ' extra for traffic)' : ''} at ${gbp(c.perHour)} an hour`, '£' + pence(r.time))}
    ${row(`Miles: ${r.miles} there and back at ${c.perMile}p a mile`, '£' + pence(r.mileage))}
    ${row(r.minUsed ? `Comes to £${pence(r.time + r.mileage)}, so the ${gbp(c.minCharge)} minimum is used` : 'Rounded to the nearest £1', gbp(r.drive))}
    ${r.cc ? row('London Congestion Charge', gbp(r.cc)) : ''}
    ${row('Delivery charge', gbp(r.total), 'big')}
    ${row(`Petrol: ${r.miles} miles at about ${r.perMile.toFixed(1)}p a mile${r.cc ? ', plus the Congestion Charge' : ''}`, gbp(r.cost))}
    ${row('You keep', `<span class="${r.keep < 0 ? 'neg' : ''}">${gbp(r.keep)}</span>`, 'big')}</div></details>`;
  out.querySelector('#dUse')?.addEventListener('click', () => { S.delFill = {id: enq.id, amount: pence(r.total), postcode: q.postcode}; S.enqQuoting = null; location.hash = '#enquiry/' + enq.id; });
  out.querySelector('#dOrder').onclick = () => {
    let d = {}; try { d = JSON.parse(localStorage.getItem(DRAFT)) || {}; } catch (e) {}
    const costName = `Petrol (${r.miles} miles)${r.cc ? ' and Congestion Charge' : ''}`;
    Object.assign(d, {fulfilment: 'delivery', deliveryFee: pence(r.total), deliveryAddress: d.deliveryAddress || (q.postcode || ''),
      costs: [...(d.costs || []).filter(x => !/^Petrol/.test(x.item || '')), {item: costName, amount: pence(r.cost)}]});
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {}
    location.hash = '#new-order'; toast('Delivery added. Fill in the customer, treats and dates.');
  };
}

function moneyInput(id, v, label, hint = '') { return `<div class="f"><label for="${id}">${label}</label><div class="money"><input type="number" inputmode="decimal" step="0.01" min="0" id="${id}" name="${id}" value="${esc(v)}"></div>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`; }
function field(id, v, label, type = 'text', hint = '') { return `<div class="f"><label for="${id}">${label}</label><input type="${type}" id="${id}" name="${id}" value="${esc(v)}">${hint ? `<span class="hint">${hint}</span>` : ''}</div>`; }

function viewForm(o) {
  const editing = !!o.id, pay = o.balancePaid ? 'paid' : P(o.deposit) > 0 ? 'deposit' : 'none';
  // Older orders kept the post date apart from delivery: show those as Postage.
  const ful = o.postDate && (!o.fulfilment || (o.fulfilment === 'delivery' && !o.deliveryDate && !o.deliveryTime)) ? 'post' : o.fulfilment;
  S.dirty = false;
  app.innerHTML = `${dataNote().includes('bad') ? dataNote() : ''}<h2>${editing ? 'Edit ' + esc(o.customerName) : 'New order'} ${isWeb(o) ? WEB_PILL : ''}</h2>${isWeb(o) ? '<div class="notice web"><span><b>Website order</b>, paid online through Stripe. Changing its dates here keeps your dates for this order only.</span></div>' : ''}
  <form id="f" novalidate>
  <fieldset><legend>Type of order</legend>
    <div class="f full"><div class="choices"><label class="tick"><input type="radio" name="orderType" id="otOrder" value="order" ${o.orderType !== 'sample' ? 'checked' : ''}>Normal order</label><label class="tick"><input type="radio" name="orderType" id="otSample" value="sample" ${o.orderType === 'sample' ? 'checked' : ''}>Sample box only</label></div>
    <p class="hint" id="sampleHint" ${o.orderType === 'sample' ? '' : 'hidden'}>A sample box is ${PRICING.sample.qty} logo biscuits for ${gbp(PRICING.sample.price)}. The price and costs are filled in for you. If they book a full order, take ${gbp(PRICING.sample.price)} off it.</p></div>
  </fieldset>
  <fieldset><legend>Customer</legend>
    <div class="full">${field('customerName', o.customerName, 'Name')}<div id="nameHits" class="suggest" hidden></div></div>${field('email', o.email, 'Email', 'email')}${field('instagram', o.instagram, 'Instagram', 'text', 'Their username, e.g. @name')}${field('phone', o.phone, 'Phone number', 'tel')}
  </fieldset>
  <fieldset><legend>Dates</legend>
    ${field('makeDate', o.makeDate, 'Date I need to make these', 'date')}<p class="hint" style="grid-column:1/-1;margin:0">The day they get it goes under Delivery below (delivery, post or collection date).${o.eventDate && !o.postDate && !o.deliveryDate && !o.collectionDate ? ' They asked for it by <b>' + fmt(o.eventDate) + '</b>.' : ''}</p>
  </fieldset>
  <fieldset><legend>The order</legend>
    <div class="f"><label class="tick"><input type="checkbox" id="biscuits" name="biscuits" ${o.biscuits ? 'checked' : ''}>Biscuits</label><label class="lab" for="biscuitQty">Quantity</label><input type="number" min="0" step="1" inputmode="numeric" id="biscuitQty" name="biscuitQty" value="${esc(o.biscuitQty)}"></div>
    <div class="f"><label class="tick"><input type="checkbox" id="cupcakes" name="cupcakes" ${o.cupcakes ? 'checked' : ''}>Cupcakes</label><label class="lab" for="cupcakeQty">Quantity</label><input type="number" min="0" step="1" inputmode="numeric" id="cupcakeQty" name="cupcakeQty" value="${esc(o.cupcakeQty)}"></div>
    <div class="f full"><label for="details">Theme, design and ideas</label><textarea id="details" name="details">${esc(o.details)}</textarea></div>
    <div class="full">${field('colourScheme', o.colourScheme, 'Colour scheme')}</div>${field('allergies', o.allergies, 'Allergies', 'text', 'Shown in red everywhere this order appears.')}${field('dietary', o.dietary, 'Dietary preference', 'text', 'For example vegan, vegetarian or halal')}
  </fieldset>
  <fieldset><legend>Images</legend>
    <div class="f full"><span class="hint" id="imgCount"></span><div class="thumbs" id="imgGrid"></div>
      <div class="row"><label class="btn" for="imgPick" id="imgAdd" tabindex="0">Add images</label><input type="file" id="imgPick" accept="image/*" multiple hidden></div>
      <p class="err" id="imgErr" hidden></p></div>
  </fieldset>
  <fieldset><legend>Packaging</legend>
    <label class="tick"><input type="checkbox" id="windowBox" name="windowBox" ${o.windowBox ? 'checked' : ''}>No wrapping, just a windowed box</label>
    <p class="small" id="postCello" hidden><b>Posted orders are always sealed in cellophane.</b> This is added by itself.</p>
    <div id="wrapBox" class="full wrapbox">
    <label class="tick"><input type="checkbox" id="cellophane" name="cellophane" ${o.cellophane ? 'checked' : ''}>Wrapped in cellophane</label>
    <div class="f"><span class="lab">Bow</span><div class="choices"><label class="tick"><input type="radio" name="bow" id="bowWith" value="with" ${o.bow === 'with' ? 'checked' : ''}>With a bow</label><label class="tick"><input type="radio" name="bow" id="bowWithout" value="without" ${o.bow === 'without' ? 'checked' : ''}>Without a bow</label></div></div>
    <div id="bowBox" class="full">${field('bowColour', o.bowColour, 'Bow colour')}</div>
    </div>
  </fieldset>
  <fieldset><legend>Delivery</legend>
    <div class="f full"><div class="choices"><label class="tick"><input type="radio" name="fulfilment" id="fDel" value="delivery" ${ful === 'delivery' ? 'checked' : ''}>Hand delivery</label><label class="tick"><input type="radio" name="fulfilment" id="fPost" value="post" ${ful === 'post' ? 'checked' : ''}>Postage</label><label class="tick"><input type="radio" name="fulfilment" id="fCol" value="collection" ${ful === 'collection' ? 'checked' : ''}>Collection</label></div></div>
    <div id="sendBox" class="full" style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
      <div class="f" style="grid-column:1/-1"><label for="deliveryAddress">Address</label><textarea id="deliveryAddress" name="deliveryAddress" style="min-height:70px">${esc(o.deliveryAddress)}</textarea></div>
      <div id="handBox" style="display:contents">${field('deliveryDate', o.deliveryDate || (ful === 'delivery' ? o.eventDate : ''), 'Date to be delivered', 'date')}${field('deliveryTime', o.deliveryTime, 'Time to be delivered', 'time')}<div style="grid-column:1/-1">${field('deliveryLocation', o.deliveryLocation, 'Location', 'text', 'Venue, room or drop-off point')}</div></div>
      <div id="postBox" style="display:contents">${field('postDate', o.postDate, 'Date to be posted', 'date')}${field('postTime', o.postTime, 'Time to be posted', 'time')}<div style="grid-column:1/-1">${field('trackingNumber', o.trackingNumber, 'Tracking number', 'text', 'From the Royal Mail receipt. You can add it after posting.')}</div></div>
    </div>
    <div id="colBox" class="full" style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
      ${field('collectionDate', o.collectionDate || (ful === 'collection' ? o.eventDate : ''), 'Collection date', 'date')}${field('collectionTime', o.collectionTime, 'Collection time', 'time')}
    </div>
  </fieldset>
  <fieldset><legend>Payment</legend>
    ${moneyInput('price', o.price, 'Total cost of treats', 'Without delivery')}
    <div id="feeBox">${moneyInput('deliveryFee', o.deliveryFee, 'Delivery charge')}</div>
    <div class="f full"><span class="lab">Has the customer paid?</span><div class="choices">
      <label class="tick"><input type="radio" name="payment" id="payNone" value="none" ${pay === 'none' ? 'checked' : ''}>Not paid yet</label>
      <label class="tick"><input type="radio" name="payment" id="payDeposit" value="deposit" ${pay === 'deposit' ? 'checked' : ''}>Deposit paid</label>
      <label class="tick"><input type="radio" name="payment" id="payFull" value="paid" ${pay === 'paid' ? 'checked' : ''}>Paid in full</label>
    </div></div>
    <div id="depBox" class="full" style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
      ${moneyInput('deposit', o.deposit, 'Deposit amount')}${field('depositDate', o.depositDate || today(), 'Date deposit was paid', 'date')}
    </div>
    <div id="paidBox" class="full">${field('paidDate', o.balancePaidDate || today(), 'Date paid in full', 'date')}</div>
    <p class="hint full" id="dueHint"></p>
  </fieldset>
  <fieldset><legend>Expenses for this order</legend>
    <div class="full lines" id="lines"></div>
    <div class="full"><button type="button" id="addLine">Add an expense</button></div>
  </fieldset>
  <div class="total" id="tot"></div>
  <p class="err" id="ferr" role="alert" hidden></p>
  <div class="bar"><button class="primary" type="submit" id="save">${editing ? 'Save changes' : 'Save order'}</button><button type="button" id="cancel">Cancel</button><span class="hint" id="drafted"></span></div>
  </form>`;
  const f = app.querySelector('#f'), linesEl = f.querySelector('#lines');
  const addLine = (c = {}) => { const d = document.createElement('div'); d.className = 'line'; const n = linesEl.children.length + Math.random().toString(36).slice(2, 6);
    d.innerHTML = `<select id="ct${n}" aria-label="Expense type">${catOpts(c.type || (c.item || c.amount ? 'Other' : ''))}</select><input type="text" id="ci${n}" aria-label="Info (optional)" placeholder="Info (optional)" value="${esc(c.item)}"><div class="money"><input type="number" id="ca${n}" aria-label="Amount" step="0.01" min="0" inputmode="decimal" value="${esc(c.amount)}"></div><button type="button" aria-label="Remove expense">✕</button>`;
    d.querySelector('button').onclick = () => { d.remove(); sync(); }; linesEl.append(d); };
  (o.costs?.length ? o.costs : [{}]).forEach(addLine);
  const read = () => { const d = Object.fromEntries(new FormData(f)); ['biscuits', 'cupcakes', 'cellophane', 'windowBox'].forEach(k => d[k] = !!f[k].checked);
    if (d.windowBox) { d.cellophane = false; d.bow = ''; d.bowColour = ''; }
    if (d.fulfilment === 'post') d.cellophane = true; // every posted order is sealed in cellophane
    d.costs = [...linesEl.children].map(l => ({type: l.querySelector('select').value, item: l.querySelector('input[type=text]').value.trim(), amount: l.querySelector('input[type=number]').value})).filter(c => c.item || c.amount);
    const p = d.payment; d.balancePaid = p === 'paid'; d.balancePaidDate = p === 'paid' ? d.paidDate : '';
    if (p === 'none') { d.deposit = ''; d.depositDate = ''; }
    if (d.fulfilment !== 'post') { d.postDate = ''; d.postTime = ''; d.trackingNumber = ''; }
    d.trackingNumber = (d.trackingNumber || '').trim().toUpperCase();
    if (d.fulfilment !== 'delivery') { d.deliveryDate = ''; d.deliveryTime = ''; d.deliveryLocation = ''; }
    if (!sendsOut(d)) d.deliveryFee = '';
    // Dates changed by hand on a website order stay as Tina set them, even if the product's dates change later.
    if (o.stripeId && ((d.postDate || '') !== (o.postDate || '') || (d.collectionDate || '') !== (o.collectionDate || '') || (d.collectionTime || '') !== (o.collectionTime || '') || (d.makeDate || '') !== (o.makeDate || ''))) d.datesFromRule = false;
    if (o.needsDates && (d.postDate || d.collectionDate || d.deliveryDate || d.eventDate)) d.needsDates = false;
    // There's no separate event date any more: it is the day they get it (delivery, post or collection day), used for sorting, money and payment due.
    d.eventDate = d.fulfilment === 'delivery' ? d.deliveryDate : d.fulfilment === 'post' ? d.postDate : d.fulfilment === 'collection' ? d.collectionDate : '';
    if (!d.eventDate) d.eventDate = o.eventDate || '';
    delete d.paidDate; delete d.balanceDue; return d; };
  function sync() {
    const d = read(), s = sums({...o, ...d}), pm = f.querySelector('input[name=payment]:checked').value;
    f.querySelector('#depBox').style.display = pm === 'deposit' ? 'grid' : 'none';
    f.querySelector('#paidBox').hidden = pm !== 'paid';
    f.querySelector('#dueHint').textContent = pm === 'paid' ? '' : d.eventDate ? 'The rest is due by ' + fmt(d.eventDate) + '.' : 'The rest is due by the ' + ({delivery: 'delivery', post: 'post', collection: 'collection'}[d.fulfilment] || 'hand-over') + ' date.';
    f.querySelector('#wrapBox').hidden = d.windowBox;
    f.querySelector('#postCello').hidden = d.fulfilment !== 'post'; if (d.fulfilment === 'post') f.cellophane.checked = true;
    f.querySelector('#bowBox').hidden = d.bow !== 'with';
    f.querySelector('#sendBox').style.display = sendsOut(d) ? 'grid' : 'none';
    f.querySelector('#handBox').style.display = d.fulfilment === 'delivery' ? 'contents' : 'none';
    f.querySelector('#postBox').style.display = d.fulfilment === 'post' ? 'contents' : 'none';
    f.querySelector('#colBox').style.display = d.fulfilment === 'collection' ? 'grid' : 'none';
    f.querySelector('#feeBox').hidden = !sendsOut(d);
    f.querySelector('#feeBox label').textContent = d.fulfilment === 'post' ? 'Postage charge' : 'Delivery charge';
    f.querySelector('#tot').innerHTML = `<div class="big" style="border:0;margin:0;padding:0"><span>Order income, including delivery</span><span>${gbp(s.income)}</span></div><div><span>Expenses</span><span>${gbp(s.costs)}</span></div>${costRows({...o, ...d})}<div><span>Profit</span><span class="${s.profit < 0 ? 'neg' : ''}">${gbp(s.profit)}</span></div><div><span>Payment outstanding</span><span>${gbp(s.outstanding)}</span></div>`;
    return d;
  }
  sync();
  f.querySelectorAll('input[name=orderType]').forEach(r => r.addEventListener('change', () => {
    const sample = f.querySelector('#otSample').checked; f.querySelector('#sampleHint').hidden = !sample;
    if (!sample) return;
    const sp = PRICING.sample, r2 = quote({lines: [{style: sp.style, qty: sp.qty, topper: sp.topper}]}), pounds = p => (p / 100).toFixed(2);
    f.biscuits.checked = true; f.cupcakes.checked = false; f.biscuitQty.value = sp.qty; f.cupcakeQty.value = ''; f.price.value = pounds(sp.price);
    if (![...linesEl.querySelectorAll('input')].some(i => i.value)) { linesEl.replaceChildren();
      [['Ingredients', r2.cost.ingredients], ['Toppers (1 sheet of 12)', r2.cost.toppers], ['Small box', r2.cost.boxes]].forEach(([item, a]) => addLine({item, amount: pounds(a)})); }
    if (!f.details.value.trim()) f.details.value = `Sample box: ${sp.qty} logo biscuits. ${gbp(sp.price)} comes off their order if they book.`;
    f.dispatchEvent(new Event('input', {bubbles: true}));
  }));
  const imgs = {kept: [...(o.images || [])], pending: [], removed: []}, grid = f.querySelector('#imgGrid'), imgErr = f.querySelector('#imgErr');
  const thumb = (src, onRemove) => { const w = document.createElement('div'); w.className = 'thumb'; const i = new Image(); i.alt = 'Order image'; if (src) i.src = src; i.onclick = () => i.src && lightbox(i.src);
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Remove image'); x.onclick = onRemove; w.append(i, x); return [w, i]; };
  async function drawImgs() {
    grid.replaceChildren(); const n = imgs.kept.length + imgs.pending.length;
    f.querySelector('#imgCount').textContent = n + ' of ' + MAX_IMAGES + ' images. Logos, inspiration and anything else for this order.';
    f.querySelector('#imgAdd').hidden = n >= MAX_IMAGES;
    const shown = imgs.kept.map(p => { const [w, i] = thumb('', () => { imgs.kept = imgs.kept.filter(x => x !== p); imgs.removed.push(p); S.dirty = true; drawImgs(); }); grid.append(w); return [p, i]; });
    imgs.pending.forEach(it => grid.append(thumb(it.url, () => { URL.revokeObjectURL(it.url); imgs.pending = imgs.pending.filter(x => x !== it); drawImgs(); })[0]));
    if (shown.length) { try { const m = await signedUrls(imgs.kept); shown.forEach(([p, i]) => { if (m[p]) i.src = m[p]; }); } catch (e) { imgErr.textContent = "Saved images couldn't load. They're still safe."; imgErr.hidden = false; } }
  }
  drawImgs();
  f.querySelector('#imgPick').addEventListener('change', async e => {
    imgErr.hidden = true; const files = [...e.target.files], room = MAX_IMAGES - imgs.kept.length - imgs.pending.length; e.target.value = '';
    for (const file of files.slice(0, room)) { try { const blob = await shrink(file); imgs.pending.push({blob, url: URL.createObjectURL(blob)}); S.dirty = true; } catch (x) { imgErr.textContent = "One image couldn't be read. Try a JPG or PNG."; imgErr.hidden = false; } }
    if (files.length > room) { imgErr.textContent = 'You can add up to ' + MAX_IMAGES + ' images, so only the first ' + room + ' were added.'; imgErr.hidden = false; }
    drawImgs();
  });
  if (!editing) {
    const nameIn = f.querySelector('#customerName'), hits = f.querySelector('#nameHits');
    nameIn.setAttribute('autocomplete', 'off');
    const people = () => { const m = new Map();
      [...S.orders].filter(x => !x.example && x.customerName).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
        .forEach(x => m.set(x.customerName.trim().toLowerCase() + '|' + (x.email || x.instagram || x.phone || '').toLowerCase(), x));
      return [...m.values()].reverse(); };
    const showHits = () => { const q = nameIn.value.trim().toLowerCase();
      const list = q ? people().filter(x => x.customerName.toLowerCase().split(/\s+/).some(w => w.startsWith(q)) || x.customerName.toLowerCase().startsWith(q)).slice(0, 6) : [];
      hits.hidden = !list.length; hits.replaceChildren(...list.map(x => { const b = document.createElement('button'); b.type = 'button';
        b.innerHTML = `<strong>${esc(x.customerName)}</strong><span class="hint">${esc([x.instagram, x.email, x.phone].filter(Boolean).join(' · ') || 'No contact details saved')}</span>`;
        b.onclick = () => { ['customerName', 'email', 'instagram', 'phone', 'deliveryAddress', 'allergies', 'dietary'].forEach(k => { if (x[k]) f[k].value = x[k]; }); hits.hidden = true; f.dispatchEvent(new Event('input', {bubbles: true}));
          toast(x.allergies || x.dietary ? 'Details added. Check the allergies and dietary preference are still right.' : 'Customer details added'); };
        return b; })); };
    nameIn.addEventListener('input', showHits);
    nameIn.addEventListener('focus', showHits);
    nameIn.addEventListener('keydown', e => { if (e.key === 'Escape') hits.hidden = true; });
    f.addEventListener('focusin', e => { if (e.target !== nameIn && !hits.contains(e.target)) hits.hidden = true; });
  }
  f.addEventListener('input', () => { const d = sync(); S.dirty = true; if (putDraft(editing ? EDIT_DRAFT + o.id : DRAFT, editing ? {...d, _base: o.updatedAt || ''} : d)) f.querySelector('#drafted').textContent = 'Your changes are kept on this device until you save'; });
  f.addEventListener('change', sync);
  f.querySelector('#addLine').onclick = () => addLine();
  f.querySelector('#cancel').onclick = () => { try { if (!editing) { localStorage.removeItem(DRAFT); localStorage.removeItem(FROM_ENQ); } else localStorage.removeItem(EDIT_DRAFT + o.id); } catch (e) {} S.dirty = false; location.hash = editing ? '#order' : '#orders'; };
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    const d = read(), e = f.querySelector('#ferr'), s = sums({...o, ...d});
    const fail = m => { e.textContent = m; e.hidden = false; e.scrollIntoView({block: 'center'}); };
    if (!d.customerName.trim()) return fail("Add the customer's name to save this order.");
    if (!d.eventDate) return fail(d.fulfilment ? 'Add the ' + ({delivery: 'delivery', post: 'post', collection: 'collection'})[d.fulfilment] + ' date to save this order.' : 'Choose hand delivery, postage or collection, and add the date, to save this order.');
    if (!d.biscuits && !d.cupcakes) return fail('Tick biscuits or cupcakes to save this order.');
    if ((d.biscuits && !d.biscuitQty) || (d.cupcakes && !d.cupcakeQty)) return fail('Add the quantity to save this order.');
    if (s.deposit > s.income) return fail(`The deposit (${gbp(s.deposit)}) is more than the order income (${gbp(s.income)}). Check both amounts.`);
    if (f.querySelector('#payDeposit').checked && !s.deposit) return fail('Add the deposit amount, or choose Not paid yet.');
    if (f.querySelector('#payDeposit').checked && !d.depositDate) return fail('Add the date the deposit was paid.');
    if (d.balancePaid && !d.balancePaidDate) return fail('Add the date the order was paid in full.');
    if (!S.db || S.failed) return fail("This can't save right now. Your entries stay on this page, so reload once you're back online.");
    const btn = f.querySelector('#save'); btn.disabled = true; e.hidden = true;
    const now = new Date().toISOString(), ref = editing ? S.db.doc('orders/' + o.id) : S.db.collection('orders').doc();
    const {id, balanceDue, ...keep} = o;
    try {
      for (const it of imgs.pending) if (!it.path) { const path = TB.uid() + '/' + ref.id + '/' + crypto.randomUUID() + '.jpg'; await TB.upload(path, it.blob); it.path = path; }
    } catch (x) { btn.disabled = false; return fail("The images didn't upload, so the order hasn't been saved. Check your connection and press Save again."); }
    try {
      await ref.set({...keep, ...d, images: [...imgs.kept, ...imgs.pending.map(i => i.path)], customerName: d.customerName.trim(), status: o.status || 'Confirmed', createdAt: o.createdAt || now, updatedAt: now});
      try { localStorage.removeItem(editing ? EDIT_DRAFT + o.id : DRAFT); } catch (x) {}
      TB.removeFiles(imgs.removed).catch(() => {});
      try { const fe = !editing && localStorage.getItem(FROM_ENQ); if (fe) { localStorage.removeItem(FROM_ENQ); enqSave(fe, {order_id: ref.id, status: 'confirmed'}); } } catch (x) {}
      S.dirty = false; S.open = ref.id; toast('Order saved'); location.hash = '#order'; calSync([S.orders.find(x => x.id === ref.id)]);
      if (d.balancePaid && !o.balancePaid) sendThanks(S.orders.find(x => x.id === ref.id) || {...keep, ...d, id: ref.id});
    } catch (x) { btn.disabled = false; fail("That didn't save. Your entries are still here, so check your connection and press Save again."); }
  });
}

function viewMoney() {
  const yrs = [...new Set([S.year, today().slice(0, 4), ...S.orders.map(o => (o.eventDate || '').slice(0, 4)), ...S.expenses.map(e => (e.date || '').slice(0, 4))].filter(Boolean))].sort();
  const rows = Array.from({length: 12}, (_, i) => { const ym = S.year + '-' + String(i + 1).padStart(2, '0'); return {ym, ...month(ym, S.orders, S.expenses)}; });
  const tot = k => rows.reduce((t, r) => t + r[k], 0), m = month(S.ym, S.orders, S.expenses), name = fmt(S.ym + '-15', {month: 'long', year: 'numeric'});
  const mo = S.orders.filter(o => o.status !== 'Cancelled' && (o.eventDate || '').startsWith(S.ym)), ahead = paidAhead(S.orders, today()),
    owed = S.orders.filter(o => o.status !== 'Cancelled' && sums(o).outstanding > 0).sort((a, b) => (a.eventDate || '9').localeCompare(b.eventDate || '9')),
    owedTot = owed.reduce((t, o) => t + sums(o).outstanding, 0), monthOwed = mo.reduce((t, o) => t + sums(o).outstanding, 0);
  const inMonth = S.expenses.filter(e => (e.date || '').startsWith(S.ym)).sort((a, b) => a.date.localeCompare(b.date));
  const ex = inMonth.filter(e => !e.source), oe = inMonth.filter(e => e.source);
  S.uc ||= ucDefault(today());
  const uc = ucPeriod(S.uc.from, S.uc.to, S.orders, S.expenses), dd = d => fmt(d, {day: 'numeric', month: 'short'});
  const ucRows = (list, empty, extra) => list.length ? `<div class="total">${list.map(r => `<div><span>${dd(r.date)}${r.guessed ? ' *' : ''} · ${esc(r.what)}${extra && r.where ? ` <span class="muted">(${esc(r.where)})</span>` : ''}</span><span>${gbp(r.amount)}</span></div>`).join('')}</div>` : `<div class="empty">${empty}</div>`;
  const ucHtml = `<details class="card uc" id="ucBox"${S.ucOpen ? ' open' : ''}><summary><h3 id="ucH" style="display:inline;margin:0">My 15th to 14th view</h3> <span class="small muted">(${dd(uc.from)} – ${dd(uc.to)}: ${gbp(uc.totalIn)} in, ${gbp(uc.totalOut)} out)</span></summary><div class="stack" style="margin-top:10px"><div class="row between"><span class="small muted">Universal Credit period</span>
    <div class="row"><button id="ucPrev" type="button" aria-label="Previous period">‹ Earlier</button><button id="ucNext" type="button" aria-label="Next period">Later ›</button></div></div>
    <div class="row" style="align-items:end">${field('ucFrom', S.uc.from, 'From', 'date')}${field('ucTo', S.uc.to, 'To', 'date')}</div>
    <p class="small muted">Counts only money that actually came in and expenses you actually paid between these dates, the way Universal Credit does. Check it against your bank statement.</p>
    <div class="stats">
      <div class="stat"><b>${gbp(uc.totalIn)}</b><span>Money in (${dd(uc.from)} – ${dd(uc.to)})</span></div>
      <div class="stat"><b>${gbp(uc.totalOut)}</b><span>Expenses paid</span></div>
      <div class="stat uc-result"><b class="${uc.profit < 0 ? 'neg' : ''}">${gbp(uc.profit)}</b><span>${uc.profit < 0 ? 'Loss' : 'Profit'} for this period</span></div>
    </div>
    ${uc.totalOut ? `<div class="stack" style="gap:6px"><h4 style="margin:0">Expenses by type, for your UC journal</h4><div class="total">${Object.entries(uc.byType).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div><span>${esc(k)}${UC_TYPE[k] ? ` <span class="muted">→ UC: ${UC_TYPE[k]}</span>` : ''}</span><span>${gbp(v)}</span></div>`).join('')}<div class="big"><span>Total expenses</span><span>${gbp(uc.totalOut)}</span></div></div></div>` : ''}
    <details><summary>Show what's counted</summary><div class="stack" style="margin-top:10px">
      <h4 style="margin:0">Money in</h4>${ucRows(uc.moneyIn, 'No money recorded as received in these dates.')}
      ${uc.moneyIn.some(r => r.guessed) ? '<p class="small muted">* No deposit date was entered, so the date the order was added is used. Add the real date in the order if it was different.</p>' : ''}
      <h4 style="margin:0">Expenses paid</h4>${ucRows(uc.moneyOut, 'No expenses in these dates.', true)}
      ${uc.moneyOut.some(r => r.guessed) ? '<p class="small muted">* Costs typed into an order are counted on its make day. Check the real dates against your receipts.</p>' : ''}
    </div></details>
    ${uc.totalOwed ? `<p class="notice"><span><b>${gbp(uc.totalOwed)} still owed</b> on orders in these dates (${uc.owed.map(r => esc(r.what)).join(', ')}). It's not counted until it's paid. If it has been paid, tick "balance paid" in the order with the date it came in.</span></p>` : ''}
    ${uc.estCosts ? `<p class="small muted">Not counted again: ${gbp(uc.estCosts)} of costs typed into orders before 7 Dec 2026, because those are already in your Expenses section.</p>` : ''}
  </div></details>`;
  const srcRow = (n, inc, exp) => `<tr><td>${esc(n)}</td><td>${gbp(inc)}</td><td>${gbp(exp)}</td><td class="${inc - exp < 0 ? 'neg' : ''}">${gbp(inc - exp)}</td></tr>`;
  app.innerHTML = `${dataNote()}<div class="row between"><h2>${esc(name)}</h2><div class="row monthpick"><button type="button" class="mstep" data-mstep="-1" aria-label="Previous month">‹</button><select id="mon" aria-label="Month" style="width:auto">${['January','February','March','April','May','June','July','August','September','October','November','December'].map((n, i) => `<option value="${String(i + 1).padStart(2, '0')}" ${S.ym.slice(5) === String(i + 1).padStart(2, '0') ? 'selected' : ''}>${n}</option>`).join('')}</select><select id="yr" aria-label="Year" style="width:auto">${yrs.map(y => `<option ${y === S.year ? 'selected' : ''}>${y}</option>`).join('')}</select><button type="button" class="mstep" data-mstep="1" aria-label="Next month">›</button>${S.downloads ? '<button id="csvO">Save orders (CSV)</button><button id="csvE">Save earnings and expenses (CSV)</button>' : ''}</div></div>
  <div class="stats mstats">
    <div class="stat"><b>${gbp(m.income)}</b><span>Income from ${m.orders} order${m.orders === 1 ? '' : 's'} made this month${m.sources['Website income'].income ? `, plus ${gbp(m.sources['Website income'].income)} website income` : ''}${m.otherIncome - m.sources['Website income'].income ? `, plus ${gbp(m.otherIncome - m.sources['Website income'].income)} other earnings` : ''}${monthOwed ? `. <a href="#owedBox" class="jumpOwed neg"><b>${gbp(monthOwed)} of this not paid yet ›</b></a>` : ''}</span></div>
    <div class="stat"><b>${gbp(m.expenses)}</b><span>Expenses: ${gbp(m.orderCosts + m.otherCosts)} on orders, ${gbp(m.other)} stock and business</span></div>
    <div class="stat mprofit ${m.profit < 0 ? 'loss' : 'gain'}"><b>${gbp(m.profit)}</b><span>${m.profit < 0 ? 'Loss' : 'Profit'} for ${esc(fmt(S.ym + '-15', {month: 'long', year: 'numeric'}))}</span>${m.profit > 0 ? `<small class="mpay">What's left after this month's expenses. Use this to decide how much to pay yourself.</small>` : ''}</div>
  </div>
  <section class="card owed" id="owedBox"><div class="row between"><h3 style="margin:0">Still to be paid to you</h3><b class="owedtot">${gbp(owedTot)}</b></div>
  ${owed.length ? `<div class="owedlist">${owed.map(o => { const late = o.eventDate && o.eventDate < today(); return `<button type="button" class="owedrow" data-open="${esc(o.id)}" data-pay="1"><span><b>${esc(o.customerName || 'Customer')}</b>${isWeb(o) ? ' ' + WEB_PILL : ''}<small>${o.eventDate ? (late ? 'Event was ' : 'Event ') + fmt(o.eventDate, {day: 'numeric', month: 'short'}) : 'No event date'}${late ? ' · <span class="neg">overdue</span>' : ''}</small></span><span class="owedamt ${late ? 'neg' : ''}">${gbp(sums(o).outstanding)}</span></button>`; }).join('')}</div><p class="small muted">Tap a name to open the order. When they pay, press "Mark balance as paid".</p>` : '<div class="empty">Nobody owes you anything. Every order is paid.</div>'}
  </section>
  ${ahead.total ? (() => { const g = {}; ahead.list.forEach(x => (g[x.o.eventDate.slice(0, 7)] ||= []).push(x)); const mn = ym => fmt(ym + '-15', {month: 'long'}), dm = d => fmt(d, {day: 'numeric', month: 'short'});
    return `<details class="notice ahead"><summary><b>${gbp(ahead.total)} paid, not made yet</b> for ${ahead.n} upcoming order${ahead.n === 1 ? '' : 's'}. Tap to see them.
    <span class="aheadmonths">${Object.entries(g).map(([ym, l]) => `<span><b>${gbp(l.reduce((t, x) => t + x.got, 0))}</b> counts in ${mn(ym)} (${l.length} order${l.length === 1 ? '' : 's'})</span>`).join('')}</span></summary>
    <p class="small" style="margin:8px 0">This money is already in your bank, but it only counts as income in the month you make and hand over the biscuits. Keep it for those orders' ingredients and packaging, and don't pay yourself from it yet.</p>
    ${Object.entries(g).map(([ym, l]) => `<h4 class="aheadh">Making in ${mn(ym)}: counts in ${mn(ym)}'s income</h4><div class="owedlist">${l.map(({o, got}) => `<button type="button" class="owedrow" data-open="${esc(o.id)}"><span><b>${esc(o.customerName || 'Customer')}</b>${isWeb(o) ? ' ' + WEB_PILL : ''}<small>${o.makeDate ? `Make ${dm(o.makeDate)} · ` : ''}Event ${dm(o.eventDate)}</small></span><span class="owedamt">${gbp(got)}</span></button>`).join('')}</div>`).join('')}</details>`; })() : ''}
  <p class="small muted">Each order counts in the month of its event, even if the customer paid earlier. Costs you type into an order count with that order. Everything in the Expenses section counts on the date you paid it. Orders added before 7 Dec 2026 have their costs in the Expenses section, so they aren't counted twice. Money received this month: ${gbp(m.received)}.</p>
  <p class="small"><a href="#ucBox" id="ucJump">See my 15th to 14th totals ↓</a></p>
  <section class="stack"><h3>Where your money came from in ${esc(name)}</h3><div class="scroll"><table><thead><tr><th>Source</th><th>Income</th><th>Expenses</th><th>Profit</th></tr></thead><tbody>
  ${srcRow('Customer orders', m.orderIncome, m.orderCosts)}${Object.entries(m.sources).map(([n, v]) => srcRow(n, v.income, v.expenses)).join('')}${srcRow('Business expenses', 0, m.other)}
  </tbody><tfoot><tr><td>Total</td><td>${gbp(m.income)}</td><td>${gbp(m.expenses)}</td><td class="${m.profit < 0 ? 'neg' : ''}">${gbp(m.profit)}</td></tr></tfoot></table></div></section>
  <section class="card"><h3>Add other earnings</h3><p class="small muted">Record money in and costs for Too Good To Go, Uber Eats and market trading, such as sales, app fees, stall fees and stock.</p>
  <form id="of" novalidate style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end">
    ${field('oeDate', today(), 'Date', 'date')}
    <div class="f"><label for="oeSrc">Where from?</label><select id="oeSrc">${SOURCES.map(s => `<option>${s}</option>`).join('')}</select></div>
    <div class="f"><label for="oeType">Income or expense?</label><select id="oeType"><option value="income">Income</option><option value="expense">Expense</option></select></div>
    ${field('oeItem', '', 'Details')}${moneyInput('oeAmt', '', 'Amount')}<button class="primary" type="submit">Add entry</button>
  </form><p class="err" id="oeErr" role="alert" hidden></p></section>
  <section class="stack"><h3>Other earnings in ${esc(name)}</h3>${oe.length ? `<div class="scroll"><table><thead><tr><th>Details</th><th>Where from</th><th>Type</th><th>Date</th><th>Amount</th><th></th></tr></thead><tbody>${oe.map(e => `<tr><td style="white-space:normal">${esc(e.item)}</td><td>${esc(e.source)}</td><td><span class="pill ${e.entryType === 'income' ? 'done' : 'pay'}">${e.entryType === 'income' ? 'Income' : 'Expense'}</span></td><td>${fmt(e.date, {day: 'numeric', month: 'short'})}</td><td>${gbp(P(e.amount))}</td><td><button class="link" data-delex="${esc(e.id)}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nothing added this month. Use the form above to add your first entry.</div>'}</section>
  <section class="stack"><h3>${esc(S.year)} month by month</h3><p class="small muted">Tap a month to see its details.</p><div class="months">
  ${rows.filter(r => r.orders || r.income || r.expenses || r.ym === S.ym).map(r => `<button type="button" class="mrow pick ${r.ym === S.ym ? 'sel' : ''}" data-ym="${r.ym}"><span class="mname">${fmt(r.ym + '-15', {month: 'long'})} <small>${r.orders} order${r.orders === 1 ? '' : 's'}</small></span><span class="mfig"><small>In</small>${gbp(r.income)}</span><span class="mfig"><small>Out</small>${gbp(r.expenses)}</span><span class="mfig ${r.profit < 0 ? 'neg' : 'pos'}"><small>${r.profit < 0 ? 'Loss' : 'Profit'}</small>${gbp(r.profit)}</span></button>`).join('')}
  <div class="mrow myear"><span class="mname">${esc(S.year)} total <small>${tot('orders')} orders</small></span><span class="mfig"><small>In</small>${gbp(tot('income'))}</span><span class="mfig"><small>Out</small>${gbp(tot('expenses'))}</span><span class="mfig ${tot('profit') < 0 ? 'neg' : 'pos'}"><small>${tot('profit') < 0 ? 'Loss' : 'Profit'}</small>${gbp(tot('profit'))}</span></div>
  </div></section>
  <section class="card"><h3>Add a business expense</h3><p class="small muted">For costs that aren't tied to one order, such as bulk ingredients, equipment or adverts. Costs for one order go in that order instead, so they aren't counted twice.</p>
  <form id="ef" novalidate style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end">
    ${field('exDate', today(), 'Date', 'date')}
    <div class="f"><label for="exCat">Type</label><select id="exCat">${catOpts()}</select></div>
    ${moneyInput('exAmt', '', 'Amount')}
    <div class="f" style="grid-column:1/-1"><label for="exItem">Info (optional)</label><input type="text" id="exItem" placeholder="Any specifics, e.g. 100 cellophane bags from Amazon"></div>
    <button class="primary" type="submit">Add expense</button>
  </form><p class="err" id="exErr" role="alert" hidden></p></section>
  <section class="stack"><h3>Business expenses in ${esc(name)}</h3>${ex.length ? `<div class="scroll"><table><thead><tr><th>Type</th><th>Date</th><th>Amount</th><th></th></tr></thead><tbody>${ex.map(e => `<tr><td>${esc(e.category || 'Other')}${e.example ? ' <span class="pill">Example</span>' : ''}</td><td>${fmt(e.date, {day: 'numeric', month: 'short'})}</td><td>${gbp(P(e.amount))}</td><td class="exbtns">${e.item && e.item !== e.category ? `<button class="link" data-exmore="${esc(e.id)}" aria-expanded="false">See more</button>` : ''}<button class="link" data-delex="${esc(e.id)}">Remove</button></td></tr>${e.item && e.item !== e.category ? `<tr class="exinfo" id="exi-${esc(e.id)}" hidden><td colspan="4">${esc(e.item)}</td></tr>` : ''}`).join('')}</tbody></table></div>` : '<div class="empty">No business expenses this month.</div>'}</section>
  <section class="stack"><h3>Orders in ${esc(name)}</h3>${mo.length ? `<div class="scroll"><table><thead><tr><th>Customer</th><th>Date</th><th>Income</th><th>Expenses</th><th>Profit</th></tr></thead><tbody>${mo.map(o => { const s = sums(o); return `<tr class="pick" data-open="${esc(o.id)}" tabindex="0"><td>${esc(o.customerName)}</td><td>${fmt(o.eventDate, {day: 'numeric', month: 'short'})}</td><td>${gbp(s.income)}</td><td>${gbp(s.costs)}</td><td class="${s.profit < 0 ? 'neg' : ''}">${gbp(s.profit)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">No orders with an event this month.</div>'}</section>${ucHtml}`;
  app.querySelector('#yr').onchange = e => { S.year = e.target.value; S.ym = S.year + S.ym.slice(4); viewMoney(); };
  app.querySelector('#mon').onchange = e => { S.ym = S.year + '-' + e.target.value; viewMoney(); };
  app.querySelectorAll('[data-mstep]').forEach(b => b.onclick = () => { const d = new Date(S.ym + '-15T12:00:00'); d.setMonth(d.getMonth() + Number(b.dataset.mstep)); S.ym = iso(d).slice(0, 7); S.year = S.ym.slice(0, 4); viewMoney(); });
  const ucKeep = () => { const o = app.querySelector('.uc details')?.open; S.ucOpen = true; viewMoney(); if (o) app.querySelector('.uc details').open = true; };
  app.querySelector('#ucBox').addEventListener('toggle', e => { S.ucOpen = e.target.open; });
  app.querySelectorAll('.jumpOwed').forEach(a => a.onclick = ev => { ev.preventDefault(); app.querySelector('#owedBox').scrollIntoView({behavior: 'smooth', block: 'start'}); });
  app.querySelector('#ucJump').onclick = ev => { ev.preventDefault(); const b = app.querySelector('#ucBox'); b.open = true; S.ucOpen = true; b.scrollIntoView({behavior: 'smooth', block: 'start'}); };
  app.querySelector('#ucPrev').onclick = () => { S.uc = ucShift(S.uc, -1); ucKeep(); };
  app.querySelector('#ucNext').onclick = () => { S.uc = ucShift(S.uc, 1); ucKeep(); };
  ['ucFrom', 'ucTo'].forEach(id => app.querySelector('#' + id).addEventListener('change', e => { const v = e.target.value; if (!v) return; S.uc = {...S.uc, [id === 'ucFrom' ? 'from' : 'to']: v}; ucKeep(); }));
  app.querySelector('#ef').addEventListener('submit', async ev => { ev.preventDefault();
    const q = id => app.querySelector('#' + id), err = q('exErr'), item = q('exItem').value.trim(), amount = q('exAmt').value, date = q('exDate').value;
    if (!P(amount) || !date) { err.textContent = 'Add a date and the amount.'; err.hidden = false; return; }
    if (!S.db) { err.textContent = "This can't save right now."; err.hidden = false; return; }
    try { await S.db.collection('expenses').add({date, item, amount, category: q('exCat').value, createdAt: new Date().toISOString()}); S.ym = date.slice(0, 7); S.year = date.slice(0, 4); toast('Expense added'); }
    catch (x) { err.textContent = "That didn't save. Check your connection and try again."; err.hidden = false; } });
  app.querySelector('#of').addEventListener('submit', async ev => { ev.preventDefault();
    const q = id => app.querySelector('#' + id), err = q('oeErr'), item = q('oeItem').value.trim(), amount = q('oeAmt').value, date = q('oeDate').value;
    if (!item || !P(amount) || !date) { err.textContent = 'Add a date, details and the amount.'; err.hidden = false; return; }
    if (!S.db || S.failed) { err.textContent = "This can't save right now."; err.hidden = false; return; }
    try { S.ym = date.slice(0, 7); S.year = date.slice(0, 4); await S.db.collection('expenses').add({date, item, amount, source: q('oeSrc').value, entryType: q('oeType').value, createdAt: new Date().toISOString()}); toast('Entry added'); }
    catch (x) { err.textContent = "That didn't save. Check your connection and try again."; err.hidden = false; } });
  const csv = async (name, head, rows) => { try { await S.downloads.save({filename: name, data: [head, ...rows].map(r => r.map(csvCell).join(',')).join('\n')}); toast('File saved'); } catch (e) { if (e?.code !== 'declined') toast("That file couldn't be saved here."); } };
  app.querySelector('#csvO')?.addEventListener('click', () => csv('tinas-orders.csv', ['Event date', 'Customer', 'Email', 'Instagram', 'Phone', 'Status', 'Biscuits', 'Cupcakes', 'Details', 'Colours', 'Allergies', 'Dietary preference', 'Make date', 'Post date', 'Tracking number', 'Delivery or collection', 'Income', 'Expenses', 'Profit', 'Deposit', 'Outstanding', 'Website order'], S.orders.map(o => { const s = sums(o); return [o.eventDate, o.customerName, o.email, o.instagram, o.phone, o.status, o.biscuits ? o.biscuitQty : '', o.cupcakes ? o.cupcakeQty : '', o.details, o.colourScheme, o.allergies, o.dietary, o.makeDate, o.postDate, o.trackingNumber || '', o.fulfilment, s.income / 100, s.costs / 100, s.profit / 100, s.deposit / 100, s.outstanding / 100, isWeb(o) ? 'Yes' : '']; })));
  app.querySelector('#csvE')?.addEventListener('click', () => csv('tinas-earnings-and-expenses.csv', ['Date', 'What', 'Type', 'Where from', 'Income or expense', 'Amount'], S.expenses.map(e => [e.date, e.item, e.category, e.source || 'Business', e.entryType === 'income' ? 'Income' : 'Expense', e.amount])));
}

/* Google Calendar: every order's make, post, delivery and collection days go into Tina's calendar by themselves */
async function calPost(cfg, body) {
  const r = await fetch(cfg.url, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify({secret: cfg.secret, ...body}), redirect: 'follow'});
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw new Error('No answer from Google');
  if (!d.ok) throw new Error(d.error || 'Google said no');
  return d;
}
const calLastOk = v => { try { v === undefined ? null : v ? localStorage.setItem(CAL_LAST, v) : localStorage.removeItem(CAL_LAST); return localStorage.getItem(CAL_LAST); } catch (e) { return null; } };
async function calSync(orders) {
  if (!S.cal) return;
  try { await calPost(S.cal, {orders: orders.filter(Boolean).map(calOrder)}); }
  catch (e) { calLastOk(''); toast("Saved, but your Google Calendar didn't update. It will try again next time you open the order book."); }
}
async function calAll(quiet) {
  if (!S.cal || S.failed) return false;
  try { const d = await calPost(S.cal, {full: true, orders: S.orders.map(calOrder)}); calLastOk(String(Date.now())); return d; }
  catch (e) { if (!quiet) throw e; return false; }
}
function calCatchUp() { const last = +calLastOk() || 0; if (S.cal && Date.now() - last > 6 * 3600000) calAll(true); }
function calNote() {
  if (S.cal || !S.db || S.failed) return '';
  return `<div class="notice"><span><b>Put your orders in Google Calendar automatically.</b> Make, post, delivery and collection days, with a reminder on the day.</span><a class="btn" href="#calendar">Set it up</a></div>`;
}
function newSecret() { const a = new Uint8Array(18); crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); }
function viewCalendar() {
  if (!S.calSecret) { let p = null; try { p = localStorage.getItem('tina-cal-secret'); } catch (e) {}
    S.calSecret = (S.cal && S.cal.secret) || p || newSecret(); try { localStorage.setItem('tina-cal-secret', S.calSecret); } catch (e) {} }
  const code = CAL_SCRIPT.replace('__SECRET__', S.calSecret), on = !!S.cal;
  app.innerHTML = `<div id="calPage" data-on="${on ? 1 : 0}" class="stack">${dataNote().includes('bad') ? dataNote() : ''}<h2>Calendar and email</h2>
  ${on ? `<section class="card" id="mailCard"><h3>Sending emails</h3><p id="mailState" class="small">Checking whether your Google connection can send emails…</p>
    <div id="mailSteps" hidden><p class="small">Your connection needs one update so it can send emails and show your email conversations with each customer. Do this on a computer if you can.</p>
    <ol style="margin:0;padding-left:20px;display:grid;gap:6px" class="small">
      <li>Press <b>Copy the code</b> below (under <b>Change the connection</b>, step 1).</li>
      <li>Open <a href="https://script.google.com/home" target="_blank" rel="noopener">script.google.com</a> and open the project you made for your calendar.</li>
      <li>Delete what's in the box, paste the new code, then press the save icon.</li>
      <li>At the top, pick <b>setUp</b> and press <b>Run</b>. Google asks for permission again, now to send email: choose your account, then <b>Advanced</b>, then <b>Go to … (unsafe)</b>, then <b>Allow</b>.</li>
      <li>Press <b>Deploy</b>, then <b>Manage deployments</b>. Press the pencil, set <b>Version</b> to <b>New version</b>, and press <b>Deploy</b>. Your link stays the same, so there's nothing to paste here.</li>
      <li>Come back and press <b>Check again</b>.</li></ol></div>
    <div class="row"><button type="button" id="mailCheck">Check again</button></div></section>
  <div class="notice"><span><b>Connected.</b> Every order goes into the <b>Tina's Orders</b> calendar in your Google Calendar by itself: make day, post day, and delivery or collection day and time. Each one pops up a reminder at 8am on the day. When you change or cancel an order, the calendar changes too.</span></div>
  <div class="row"><button class="primary" id="calNow">Update my calendar now</button></div><p class="small muted" id="calMsg" role="status"></p>
  ${shopCard()}
  <details class="card"><summary>Change the connection</summary><div class="stack" style="margin-top:10px">` : `<p>Do this once, on a computer if you can. It takes about 5 minutes. After that, every order goes into your Google Calendar by itself, with a reminder on the day, and you can send quote emails from your Gmail straight from the order book.</p>`}
  <section class="card"><h3>1. Copy your calendar code</h3><p class="small muted">It has your own secret key in it, so keep it to yourself.</p>
    <textarea id="calCode" readonly style="font-family:monospace;font-size:12px;min-height:120px">${esc(code)}</textarea>
    <div class="row"><button id="calCopy" type="button">Copy the code</button></div></section>
  <section class="card"><h3>2. Put it in Google</h3><ol style="margin:0;padding-left:20px;display:grid;gap:6px">
    <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a>, signed in to your business Google account. A new project opens.</li>
    <li>Delete what's in the box, paste the code, then press the save icon.</li>
    <li>At the top, pick <b>setUp</b> and press <b>Run</b>. Google asks for permission to use your calendar and send email: choose your account, then <b>Advanced</b>, then <b>Go to … (unsafe)</b>, then <b>Allow</b>. This is your own code, so that's fine.</li>
    <li>Press <b>Deploy</b>, then <b>New deployment</b>. Press the cog and choose <b>Web app</b>. Set <b>Execute as</b> to <b>Me</b> and <b>Who has access</b> to <b>Anyone</b>. Press <b>Deploy</b>.</li>
    <li>Copy the <b>Web app URL</b> it shows you. It ends in <b>/exec</b>.</li></ol></section>
  <section class="card"><h3>3. Paste the link here</h3>
    <div class="f"><label for="calUrl">Web app URL</label><input type="text" id="calUrl" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(S.cal && S.cal.secret === S.calSecret ? S.cal.url : '')}"></div>
    <p class="err" id="calErr" role="alert" hidden></p>
    <div class="row"><button class="primary" id="calSave" type="button">Connect and add all my orders</button></div></section>
  ${on ? '<div class="row"><button class="danger" id="calOff" type="button">Stop putting orders in my calendar</button></div></div></details>' : ''}</div>`;
  const q = id => app.querySelector('#' + id);
  const mailCheck = async () => { const st = q('mailState'); if (!st) return; st.textContent = 'Checking…';
    try { const d = await calPost(S.cal, {action: 'ping'}); const ok = !!(d.mail && d.thread && d.emoji && d.inline && d.pics && d.fresh && d.brand && d.meta); q('mailSteps').hidden = ok;
      st.innerHTML = ok ? '<b>Ready.</b> Quote emails are sent from your Gmail, from <b>Tina\'s Bespoke Treats</b>. Your payment details picture is only sent when you tick it. Replies follow on in the same email chain as the customer\'s request.' : '<b>One update needed.</b> Follow these steps once.'; }
    catch (x) { st.textContent = "Google didn't answer. Check your connection and press Check again."; } };
  q('mailCheck')?.addEventListener('click', mailCheck); mailCheck();
  if (on) wireShop(q);
  q('calCopy').onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Code copied'); } catch (e) { q('calCode').select(); toast('Press and hold to copy'); } };
  q('calNow')?.addEventListener('click', async e => { e.target.disabled = true; q('calMsg').textContent = 'Updating…';
    try { await calAll(false); q('calMsg').textContent = 'Your calendar is up to date.'; } catch (x) { q('calMsg').textContent = "That didn't work: " + x.message + '. Check your connection and try again.'; } e.target.disabled = false; });
  q('calOff')?.addEventListener('click', async () => { try { await TB.del('expenses', CAL_ID); S.calSecret = null; try { localStorage.removeItem('tina-cal-secret'); } catch (x) {} await load(); toast('Orders will no longer go in your calendar'); viewCalendar(); } catch (e) { toast("That didn't work. Try again."); } });
  q('calSave').onclick = async e => {
    const err = q('calErr'), url = q('calUrl').value.trim(); err.hidden = true;
    const bad = m => { err.textContent = m; err.hidden = false; e.target.disabled = false; };
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(url)) return bad('Paste the Web app URL from step 2. It starts with https://script.google.com and ends with /exec.');
    e.target.disabled = true; e.target.textContent = 'Connecting…';
    const cfg = {url, secret: S.calSecret};
    try { await calPost(cfg, {orders: []}); }
    catch (x) { e.target.textContent = 'Connect and add all my orders'; return bad(x.message === 'wrong secret' ? "Google answered, but the code there isn't this one. Copy the code again (step 1), paste it over the old one, save, then Deploy → Manage deployments → edit → New version." : "Google didn't answer. Check the link, and that Who has access is set to Anyone."); }
    try { await TB.put('expenses', CAL_ID, cfg); await load(); }
    catch (x) { e.target.textContent = 'Connect and add all my orders'; return bad("Connected, but the setting didn't save. Check your connection and try again."); }
    try { e.target.textContent = 'Adding your orders…'; await calAll(false); toast('Connected. Your orders are in Google Calendar.'); }
    catch (x) { toast('Connected. Some orders will be added next time you open the order book.'); }
    viewCalendar(); window.scrollTo(0, 0);
  };
}

/* events */
app.addEventListener('click', async e => {
  const t = e.target.closest('[data-open],[data-enq],[data-ym],[data-exmore],[data-delex],#clearEx'); if (!t) return;
  if (t.dataset.open) { S.open = t.dataset.open; S.toPay = !!t.dataset.pay; location.hash = '#order'; }
  if (t.dataset.enq) location.hash = '#enquiry/' + t.dataset.enq;
  else if (t.dataset.ym) { S.ym = t.dataset.ym; viewMoney(); }
  else if (t.dataset.exmore) { const r = document.getElementById('exi-' + t.dataset.exmore); if (r) { r.hidden = !r.hidden; t.textContent = r.hidden ? 'See more' : 'See less'; t.setAttribute('aria-expanded', String(!r.hidden)); } }
  else if (t.dataset.delex) { try { await S.db.doc('expenses/' + t.dataset.delex).delete(); toast('Expense removed'); } catch (x) { toast("That didn't remove. Try again."); } }
  else if (t.id === 'clearEx') { t.disabled = true; try { for (const o of S.orders.filter(x => x.example)) await S.db.doc('orders/' + o.id).delete(); for (const x of S.expenses.filter(x => x.example)) await S.db.doc('expenses/' + x.id).delete(); toast('Examples removed'); } catch (x) { t.disabled = false; toast("That didn't finish. Try again."); } }
});
app.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('tr.pick')) e.target.click(); });
app.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; const p = e.target.selectionStart; viewOrders(); const i = app.querySelector('#q'); i.focus(); i.setSelectionRange(p, p); } });
app.addEventListener('change', e => { if (e.target.id === 'fs') { S.status = e.target.value; viewOrders(); } });

function go() {
  const r = route();
  if (r === 'new-order') { let d = {}; try { d = JSON.parse(localStorage.getItem(DRAFT)) || {}; } catch (e) {} render(); viewForm(d); window.scrollTo(0, 0); return; }
  if (r === 'price') { history.replaceState(null, '', '#delivery'); return go(); } // old link to Price it
  if (r !== 'delivery') S.enqQuoting = null;
  if (r === 'delivery') { render(); viewDelivery(); window.scrollTo(0, 0); return; }
  if (r === 'enquiry-new') { render(); viewEnquiryNew(); window.scrollTo(0, 0); return; }
  if (r.startsWith('enquiry/')) S.enqTyping = false;
  if (r === 'calendar') { render(); window.scrollTo(0, 0); return; }
  if (r === 'edit') { const o = S.orders.find(x => x.id === S.open); if (!o) { location.hash = '#orders'; return; } const dr = getDraft(EDIT_DRAFT + o.id), base = JSON.parse(JSON.stringify(o)); if (dr && dr._base === (o.updatedAt || '')) { delete dr._base; Object.assign(base, dr); setTimeout(() => toast('Your unsaved changes are back'), 300); } render(); viewForm(base); window.scrollTo(0, 0); return; }
  S.dirty = false; render(); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { if (S.db) go(); });

/* data */
const gate = document.getElementById('gate'), shell = [document.querySelector('.top'), app, document.getElementById('foot')];
const showShell = on => { gate.hidden = on; shell.forEach(el => el.hidden = !on); };
function refDoc(table, id) {
  return {id,
    set: async data => { const {id: _, ...d} = data; await TB.put(table, id, d); await load(); if (table === 'orders') syncReviews(); },
    update: async patch => { const cur = S[table].find(x => x.id === id) || {}; const {id: _, ...d} = cur; await TB.put(table, id, {...d, ...patch}); await load(); if (table === 'orders') syncReviews(); },
    delete: async () => { await TB.del(table, id); await load(); if (table === 'orders') syncReviews(); }};
}
const db = {
  doc: path => { const [t, id] = path.split('/'); return refDoc(t, id); },
  collection: t => ({doc: () => refDoc(t, crypto.randomUUID()), add: data => refDoc(t, crypto.randomUUID()).set(data)}),
};
S.downloads = {save: async ({filename, data}) => { const u = URL.createObjectURL(new Blob([data], {type: 'text/csv'})), a = document.createElement('a'); a.href = u; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }};
async function load() {
  try {
    const [o, e] = await Promise.all([TB.list('orders'), TB.list('expenses')]);
    const cfg = e.find(r => r.id === CAL_ID);
    S.cal = cfg && cfg.data && cfg.data.url && cfg.data.secret ? cfg.data : null;
    const pay = e.find(r => r.id === PAY_ID); S.payImage = pay && pay.data && pay.data.path || '';
    const shop = e.find(r => r.id === SHOP_ID); S.rules = shop && shop.data && Array.isArray(shop.data.rules) ? shop.data.rules : DEFAULT_RULES;
    S.orders = o.map(r => ({...r.data, id: r.id})); S.expenses = e.filter(r => r.id !== CAL_ID && r.id !== PAY_ID && r.id !== SHOP_ID).map(r => ({...r.data, id: r.id})); S.failed = false;
    await loadEnquiries();
  } catch (x) {
    if (x.status === 401) { await TB.signOut(); S.orders = []; S.expenses = []; S.db = null; showShell(false); return; }
    S.failed = true;
  }
  render();
}
// ---- Website orders card: Stripe link status, and the dates for each product ----
function shopCard() {
  const waiting = [...new Set(S.orders.filter(o => o.stripeId && o.needsDates && !o.handedOver).map(o => o.product))];
  const row = (r, i) => `<div class="card stack shoprule" data-i="${i}" style="padding:12px">
    <div class="f"><label>Product name has the words</label><input type="text" class="rmatch" value="${esc(r.match || '')}" placeholder="e.g. Christmas"></div>
    <div class="f"><label>What's in it (short)</label><input type="text" class="rinfo" value="${esc(r.info || '')}" placeholder="e.g. 8 biscuits, 4 piping bags, 2 sprinkle packets"></div>
    <div class="f"><label>Make day</label><input type="date" class="rmake" value="${esc(r.make || '')}"></div>
    <div class="f"><label>Posted orders go out on</label><input type="date" class="rpost" value="${esc(r.post || '')}"></div>
    <div class="f"><label>Collection day</label><input type="date" class="rcollect" value="${esc(r.collect || '')}"></div>
    <div class="f"><label>Collection time</label><input type="text" class="rtime" value="${esc(r.collectTime || '')}" placeholder="e.g. 1pm to 7pm"></div>
    <div class="row"><button type="button" class="rdel">Remove</button></div></div>`;
  return `<section class="card" id="shopCard"><h3>Website orders</h3>
    <p id="stripeState" class="small">Checking your Stripe link…</p>
    <p id="stripeLast" class="small muted" role="status"></p>
    <div id="stripeSteps" hidden class="small"><p>To bring website orders in by themselves, your Google connection needs a read-only key from Stripe. Do this once, on a computer:</p>
    <ol style="margin:0;padding-left:20px;display:grid;gap:6px">
      <li>In Stripe, go to <b>Developers</b> → <b>API keys</b> → <b>Create secret key</b>.</li>
      <li>Choose <b>Building your own integration</b> → <b>Continue</b> → <b>Custom permissions</b>.</li>
      <li>Leave everything as None, set <b>Checkout Sessions</b> to <b>Read</b>, name it "Order book" and create it. If Stripe emails you a verification link, open it in the same browser you're signed in to Stripe with.</li>
      <li>Copy the key (it starts <b>rk_live_</b>).</li>
      <li>In <a href="https://script.google.com/home" target="_blank" rel="noopener">script.google.com</a>, open your calendar project → the cog (<b>Project Settings</b>) → <b>Add script property</b>. Property: <b>STRIPE_KEY</b>, Value: your key. Save.</li>
      <li>Back in the code, pick <b>setUp</b>, press <b>Run</b> and allow the permissions.</li>
      <li>Come back and press <b>Check again</b>.</li></ol>
    <div class="row"><button type="button" id="stripeCheck">Check again</button></div></div>
    ${waiting.length ? `<div class="notice"><span><b>These need dates:</b> ${waiting.map(esc).join('; ')}. Add a product below with a word from its name, then save.</span></div>` : ''}
    <h4 style="margin:6px 0 0">Dates for each product</h4>
    <p class="small muted">Each website order gets the dates of the product it matches, and goes into your calendar with its make day (2 days before it goes out, if you leave Make day empty). Change a date here and orders not yet handed over move too.</p>
    <div id="shopRules" class="stack">${(S.rules || []).map(row).join('')}</div>
    <div class="row"><button type="button" id="ruleAdd">Add a product</button><button type="button" class="primary" id="ruleSave">Save dates</button></div>
    <p class="small muted" id="ruleMsg" role="status"></p></section>`;
}
function wireShop(q) {
  const check = async () => { const st = q('stripeState'); if (!st) return; st.textContent = 'Checking…';
    try { const d = await calPost(S.cal, {action: 'ping'}); const ok = !!d.stripeKey; q('stripeSteps').hidden = ok;
      st.innerHTML = ok ? '<b>Linked to Stripe.</b> Paid website orders are added here by themselves, with the customer, what they bought, the address and the dates for that product.' : '<b>Not linked to Stripe yet.</b> Website orders can still be seen in Stripe until you do this once.';
      if (ok) { const m = q('stripeLast'); if (m) m.textContent = 'Looking for website orders…'; await importStripe(); const r = S.stripeMsg, m2 = q('stripeLast');
        if (m2 && r) m2.innerHTML = r.ok ? `Last checked just now: <b>${r.found}</b> paid website order${r.found === 1 ? '' : 's'} in Stripe since 1 November${r.added ? `, <b>${r.added} new</b> added` : ', all already in your order book'}.` : `<span class="neg">Stripe didn't answer: ${esc(r.error)}.</span> Try again in a minute. If it keeps happening, tell Claude.`; } }
    catch (x) { st.textContent = "Google didn't answer. Try again in a moment."; } };
  q('stripeCheck')?.addEventListener('click', check); check();
  const read = () => [...app.querySelectorAll('.shoprule')].map(c => ({match: c.querySelector('.rmatch').value.trim(), info: c.querySelector('.rinfo').value.trim(), make: c.querySelector('.rmake').value, post: c.querySelector('.rpost').value,
    collect: c.querySelector('.rcollect').value, collectTime: c.querySelector('.rtime').value.trim()})).filter(r => r.match);
  q('ruleAdd').onclick = () => { S.rules = [...read(), {match: '', info: '', make: '', post: '', collect: '', collectTime: ''}]; viewCalendar(); setTimeout(() => { const all = app.querySelectorAll('.rmatch'); all[all.length - 1]?.focus(); }, 0); };
  app.querySelectorAll('.rdel').forEach(b => b.onclick = () => { b.closest('.shoprule').remove(); });
  q('ruleSave').onclick = async e => {
    e.target.disabled = true; q('ruleMsg').textContent = 'Saving…';
    try {
      S.rules = read(); await TB.put('expenses', SHOP_ID, {rules: S.rules});
      const moved = [];
      for (const o of S.orders.filter(o => o.stripeId && o.datesFromRule && !o.handedOver)) {
        const nd = ruleDates(o, ruleFor(o.product), ''), {id, ...d} = o;
        if (nd.makeDate === (o.makeDate || '') && nd.postDate === (o.postDate || '') && nd.collectionDate === (o.collectionDate || '') && nd.collectionTime === (o.collectionTime || '')) continue;
        if (!(nd.postDate || nd.collectionDate) && (o.postDate || o.collectionDate) && !o.needsDates) continue;
        await TB.put('orders', id, {...d, ...nd, updatedAt: new Date().toISOString()}); moved.push(id);
      }
      await load(); if (moved.length) calSync(S.orders.filter(o => moved.includes(o.id))); importStripe();
      toast(moved.length ? 'Dates saved. ' + moved.length + ' website order' + (moved.length > 1 ? 's' : '') + ' updated.' : 'Dates saved');
      viewCalendar();
    } catch (x) { q('ruleMsg').textContent = "That didn't save. Check your connection and try again."; e.target.disabled = false; }
  };
}
// ---- Website (Stripe) orders ----
// Paid Stripe checkouts are fetched through your Google script and saved as orders (one per payment, never twice),
// then they go into your Google Calendar like any other order.
const STRIPE_FROM = Date.parse('2026-11-01T00:00:00Z');
// Dates for each product sold on the website. Tina sets these in the order book (Calendar page → Website orders).
// A rule matches when the Stripe product name contains its words, so one rule can cover a whole range.
const XMAS = {make: '2026-12-14', post: '2026-12-15', collect: '2026-12-18', collectTime: '1pm to 7pm'};
// First match wins, so the most specific words come first. "info" is the short "what's in it", as on the website.
const DEFAULT_RULES = [
  {match: 'decorating', ...XMAS, info: '8 Christmas biscuits, 4 piping bags of royal icing (beige, red, green and white), 2 packets of festive sprinkles, in a gift box.'},
  {match: 'paint', ...XMAS, info: '4 biscuits: lined letter biscuits to write to Santa and Christmas biscuits to paint, with edible paint palette, edible pens and a paint brush, activity card and gift box. Each biscuit individually wrapped.'},
  {match: 'Letter to Santa', ...XMAS, info: 'Lined letter biscuits to write to Santa, with edible pens, in a gift box. Each biscuit individually wrapped.'},
  {match: 'Christmas', ...XMAS},
  {match: 'Santa', ...XMAS}
];
// Stripe's fee for a standard UK card: 1.5% + 20p (Stripe UK pricing). Premium and non-UK cards cost a little more;
// the amount can be corrected in the order, and it is then kept.
const STRIPE_FEE_NOTE = 'Stripe fee (estimated: 1.5% + 20p, standard UK card)';
const stripeFee = total => (Math.round(Math.round(total * 100) * 0.015 + 20) / 100).toFixed(2);
const feeLine = total => ({type: 'Card fees (Stripe)', item: STRIPE_FEE_NOTE, amount: stripeFee(total)});
const isPostage = n => /postage|royal mail|tracked 24|delivery|shipping/i.test(n || '');
// Valentine's 2027: every Valentine's website order is posted on Thu 11 Feb (made the day before); collections are on 11 or 13 Feb, as the customer chose.
const VAL_RULE = {match: 'valentine', make: '2027-02-10', post: '2027-02-11', collect: '', collectTime: ''};
const ruleFor = name => /valentine/i.test(String(name || '')) ? VAL_RULE : (S.rules || []).find(r => r.match && String(name || '').toLowerCase().includes(r.match.trim().toLowerCase()));
// The dates an order gets from its product's rule (or from a date the customer typed at checkout).
function ruleDates(o, rule, picked) {
  const post = o.fulfilment === 'post', r = rule || {};
  const pd = post ? r.post || picked || '' : '', cd = post ? '' : r.collect || picked || '';
  const md = (pd || cd) ? (r.make && r.make <= (pd || cd) ? r.make : addDays(pd || cd, -2)) : '';
  return {makeDate: md, postDate: pd, postTime: '', collectionDate: cd, collectionTime: post ? '' : r.collectTime || '', eventDate: pd || cd, needsDates: !(pd || cd), datesFromRule: true};
}
let stripeBusy = false;
// The same Stripe payment always gets the same order id, so an order can never be added twice.
async function stripeUuid(sid) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('stripe:' + sid)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20, 32);
}
let stripeRun = null;
function importStripe() { if (!stripeRun) stripeRun = importStripeNow().finally(() => { stripeRun = null; }); return stripeRun; }
async function importStripeNow() {
  if (!S.cal || S.failed) return;
  stripeBusy = true;
  try {
    const d = await calPost(S.cal, {action: 'stripe', since: STRIPE_FROM});
    const have = new Set(S.orders.map(o => o.stripeId).filter(Boolean)), added = [];
    let fixed = 0;
    // Keep every website order up to date, one save per order:
    // its product's current dates (unless Tina changed that order's dates by hand), cellophane when posted, and the Stripe fee.
    const moved = [];
    for (const o of S.orders.filter(o => o.stripeId)) {
      const {id, ...rec} = o, patch = {};
      if (o.datesFromRule && !o.handedOver) {
        const nd = ruleDates(o, ruleFor(o.product), '');
        if ((nd.postDate || nd.collectionDate) && !(nd.makeDate === (o.makeDate || '') && nd.postDate === (o.postDate || '') && nd.collectionDate === (o.collectionDate || '') && nd.collectionTime === (o.collectionTime || ''))) { Object.assign(patch, nd); moved.push(id); }
      }
      if (o.fulfilment === 'post' && !o.cellophane) patch.cellophane = true;
      const info = (ruleFor(o.product) || {}).info || ''; if (info && info !== (o.productInfo || '')) patch.productInfo = info;
      if (!o.stripeFee) { patch.costs = [...(o.costs || []), feeLine((parseFloat(o.price) || 0) + (parseFloat(o.deliveryFee) || 0))]; patch.stripeFee = true; }
      if (!Object.keys(patch).length) continue;
      await TB.put('orders', id, {...rec, ...patch, updatedAt: new Date().toISOString()}); fixed++;
    }
    if ((d.sessions || []).some(x => !have.has(x.id)) && !S.enqLoaded) { try { await loadEnquiries(); } catch (x) {} }
    for (const x of d.sessions || []) {
      if (have.has(x.id)) continue;
      const goods = x.items.filter(i => !isPostage(i.name)), carriage = x.items.filter(i => isPostage(i.name));
      const items = goods.map(i => i.qty + ' × ' + i.name).join(', ') || 'Website order';
      const fee = x.shipping + carriage.reduce((t, i) => t + (i.total || 0), 0);
      const post = !!x.address || carriage.length > 0, paid = new Date(x.created).toISOString();
      const df = x.fields.find(f => /date/i.test(f.label) && f.value), pt = df && Date.parse(df.value + ' 12:00');
      const meta = x.meta || {}, picked = /^\d{4}-\d{2}-\d{2}$/.test(meta.date || '') ? meta.date : pt ? new Date(pt).toISOString().slice(0, 10) : '';
      const base = {customerName: x.name || x.email || 'Website customer', email: x.email, phone: x.phone, product: items, stripeId: x.id, source: 'Website (Stripe)',
        details: ['Paid online through Stripe on ' + fmt(paid.slice(0, 10)) + '.', ...carriage.map(i => i.name), ...x.fields.filter(f => f.value).map(f => f.label + ': ' + f.value)].join('\n'),
        price: (x.total - fee).toFixed(2), deliveryFee: fee ? fee.toFixed(2) : '', balancePaid: true, balancePaidDate: paid.slice(0, 10),
        fulfilment: post ? 'post' : meta.method === 'delivery' ? 'delivery' : 'collection', deliveryAddress: x.address, status: 'Confirmed', createdAt: paid, updatedAt: new Date().toISOString()};
      // The full order the customer filled in on the website (words, colours, shapes, wrapping, allergies…) is saved as an enquiry
      // just before they pay; its id comes back from Stripe, so copy every answer into the order.
      const enq = meta.enquiry_id && (S.allEnq || S.enquiries || []).find(e => e.id === meta.enquiry_id);
      if (enq) {
        const groups = (enq.answers || []).filter(g => g && g.rows && !/^customer$/i.test(g.title || ''));
        base.details = 'FULL ORDER FROM THE WEBSITE\n' + groups.map(g => (g.title ? g.title.toUpperCase() + '\n' : '') + g.rows.filter(r => r && r[1] !== '' && r[1] != null).map(r => r[0] + ': ' + r[1]).join('\n')).join('\n\n') + '\n\n' + base.details;
        base.enquiryId = enq.id; base.phone = base.phone || enq.phone || ''; base.customerName = enq.name || base.customerName;
        if (!base.deliveryAddress) { const addr = groups.flatMap(g => g.rows).find(r => /address/i.test(r[0] || '')); if (addr) base.deliveryAddress = addr[1]; }
      }
      const o = {...base, ...ruleDates(base, ruleFor(items), picked), costs: [feeLine(x.total)], stripeFee: true, ...(paid >= WEB_AUTO_FROM ? {thanksSentAt: paid.slice(0, 10), thanksAuto: true} : {}), cellophane: post, productInfo: (ruleFor(items) || {}).info || ''};
      const oid = await stripeUuid(x.id);
      await TB.put('orders', oid, o);
      if (enq) { try { await TB.patchRow('enquiries', enq.id, {order_id: oid, status: 'confirmed', updated_at: new Date().toISOString()}); enq.order_id = oid; enq.status = 'confirmed'; } catch (x) {} }
      added.push(o);
    }
    if (fixed && !added.length) { await load(); if (moved.length) calSync(S.orders.filter(o => moved.includes(o.id))); }
    if (added.length) { await load(); for (const a of added) { const fresh = S.orders.find(x => x.stripeId === a.stripeId); if (fresh) await sendThanks(fresh); } if (moved.length) calSync(S.orders.filter(o => moved.includes(o.id))); calSync(S.orders.filter(o => added.some(a => a.stripeId === o.stripeId))); toast(added.length + ' new website order' + (added.length > 1 ? 's' : '') + ' added from Stripe' + (added.some(o => o.needsDates) ? '. One needs dates: see Calendar → Website orders' : '')); }
    S.stripeMsg = {ok: true, at: Date.now(), found: (d.sessions || []).length, added: added.length};
  } catch (e) { S.stripeMsg = {ok: false, at: Date.now(), error: e.message}; /* no Stripe key yet, or offline: try again next time */ }
  finally { stripeBusy = false; }
}
async function enter() { S.db = db; showShell(true); go(); await load(); calCatchUp(); await importStripe(); syncReviews(); }
document.addEventListener('visibilitychange', async () => { if (!document.hidden && S.db) { await load(); calCatchUp(); await importStripe(); syncReviews(); } });
document.getElementById('out').onclick = async () => { await TB.signOut(); location.reload(); };
document.getElementById('login').addEventListener('submit', async ev => {
  ev.preventDefault();
  const e = document.getElementById('lerr'), b = document.getElementById('lbtn'); e.hidden = true; b.disabled = true;
  try { await TB.signIn(document.getElementById('lmail').value.trim(), document.getElementById('lpass').value); document.getElementById('lpass').value = ''; await enter(); }
  catch (x) { e.textContent = x.status === 400 ? "That email or password isn't right." : "Sign-in didn't work. Check your connection and try again."; e.hidden = false; }
  b.disabled = false;
});
(async () => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (location.protocol !== 'https:' && !local) { showShell(false); document.getElementById('login').hidden = true; document.getElementById('nosec').hidden = false; return; }
  if (await TB.resume()) await enter(); else showShell(false);
})();
})();
