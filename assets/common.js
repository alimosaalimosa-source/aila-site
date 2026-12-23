// common.js — الاتصال بالخادم والتنسيق (مشترك بين صفحة العرض ولوحة الإدارة)
'use strict';
const $ = (id) => document.getElementById(id);
const FIELDS = [
  ['sales', 'المبيعات', 1], ['purchases', 'المشتريات', -1], ['expenses', 'المصروفات', -1], ['credit', 'الدائن', -1], ['debit', 'المدين', 1]
];
// المحفظة الإلكترونية: حساب مستقل عن النقدية
const WFIELDS = [['walletIn', 'وارد المحفظة', 1], ['walletOut', 'صادر المحفظة', -1]];
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const money = (v) => nf.format(v).replace('-', '−');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** رقم للعرض. signed: يلوّن ويضع + أو − */
const num = (v, signed) => `<span class="num ${signed || v < 0 ? (v > 0 ? 'pos' : v < 0 ? 'neg' : '') : ''}">${signed && v > 0 ? '+' : ''}${money(v)}</span>`;
/** مثل num، والقيمة غير المسجلة تظهر شرطة لا صفراً */
const opt = (v, signed) => (v === null || v === undefined ? '<span class="muted">—</span>' : num(v, signed));
const utc = (iso) => new Date(iso + 'T00:00:00Z');
const dateFmt = (o) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', ...o });
const longDate = (iso) => dateFmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(utc(iso));
const dayName = (iso) => dateFmt({ weekday: 'long' }).format(utc(iso));
const dmy = (iso) => iso.split('-').reverse().join('/');
const addDays = (iso, n) => new Date(utc(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
const cents = (v) => Math.round(v * 100);
const sumOf = (rows, k) => rows.reduce((a, r) => a + cents(r[k] || 0), 0) / 100;
/** خلايا أي يوم في جداول السجل (نقدية ثم محفظة) */
const dayCells = (r) => FIELDS.map(([k]) => `<td class="n">${num(r[k])}</td>`).join('') + `<td class="n">${num(r.net, true)}</td><td class="n"><b>${num(r.closing)}</b></td>` + WFIELDS.map(([k]) => `<td class="n w">${opt(r[k])}</td>`).join('') + `<td class="n w">${opt(r.walletNet, true)}</td><td class="n w"><b>${opt(r.walletClosing)}</b></td>`;
const dayHead = (extra) => `<thead><tr><th>التاريخ</th>${HEAD.slice(1).map((h) => `<th class="n">${h}</th>`).join('')}${WHEAD.map((h) => `<th class="n w">${h}</th>`).join('')}${extra}</tr></thead>`;

/** يحوّل ما يكتبه المستخدم إلى رقم للمعاينة فقط؛ التحقق النهائي على الخادم. الفارغ = 0 */
function parseMoney(s) {
  s = String(s).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/٬/g, ',').replace(/٫/g, '.').trim();
  if (s === '') return 0;
  return /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN;
}

class ApiError extends Error { constructor(code, message, extra) { super(message); this.code = code; this.extra = extra; } }
async function api(body, ms = 45000) {
  const url = window.APP_CONFIG.apiUrl;
  if (!url) throw new ApiError('CONFIG', 'الموقع غير مربوط بالخادم بعد. ضع رابط Apps Script في ملف config.js.');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  let j;
  try {
    // text/plain يجعل الطلب بسيطاً فلا يحتاج CORS preflight الذي لا يدعمه Apps Script
    const r = body ? await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal })
      : await fetch(url + '?action=data', { signal: ctl.signal, cache: 'no-store' });
    j = await r.json();
  } catch (e) { throw new ApiError('NETWORK', 'تعذر الاتصال بالخادم. تأكد من الإنترنت.'); }
  finally { clearTimeout(timer); }
  if (!j.ok) throw new ApiError(j.code, j.message, j.extra);
  return j.data;
}
function notice(text, kind) { const n = $('notice'); n.hidden = !text; n.className = 'notice ' + (kind || ''); n.textContent = text || ''; }
function stats(items) { return items.map(([k, html, cls]) => `<div class="${cls || ''}"><dt>${esc(k)}</dt><dd>${html}</dd></div>`).join(''); }
const cashStats = (r) => stats([...FIELDS.map(([k, n]) => [n, num(r[k])]), ['صافي الحركة', num(r.net, true), 'strong'], ['رصيد نهاية اليوم', num(r.closing), 'strong']]);
function dayStats(r) {
  return '<div class="group">النقدية</div>' + cashStats(r)
    + '<div class="group wallet-ink">المحفظة الإلكترونية</div>' + stats([...WFIELDS.map(([k, n]) => [n, opt(r[k])]), ['صافي حركة المحفظة', opt(r.walletNet, true)], ['رصيد المحفظة', opt(r.walletClosing), 'strong wallet']])
    + (r.notes ? stats([['ملاحظات', esc(r.notes), 'wide']]) : '');
}
function showTab(ids, fallback) {
  const id = ids.includes(location.hash.slice(1)) ? location.hash.slice(1) : fallback;
  ids.forEach((x) => { $(x).hidden = x !== id; });
  document.querySelectorAll('.tabs a').forEach((a) => (a.hash === '#' + id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  scrollTo(0, 0);
  return id;
}
