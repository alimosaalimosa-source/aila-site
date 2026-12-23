'use strict';
const TABS = ['dashboard', 'log', 'reports'], CACHE = 'ledger_public_v1';
let data = null, shown = 60;
Chart.defaults.font.family = 'Tajawal, Tahoma, Arial'; Chart.defaults.color = '#5b6b70';
const C = { sales: '#257de0', purchases: '#f47230', expenses: '#00a583', credit: '#d9558b', debit: '#6a4ce2', closing: '#0f4c5c', walletIn: '#008a17', walletOut: '#d63a3b', walletClosing: '#8a4fc9' };
const CHARTS = [
  { id: 'balance', title: 'تطور الرصيد التراكمي', keys: ['closing'], line: true, full: true },
  { id: 'compare', title: 'المبيعات مقابل المشتريات', keys: ['sales', 'purchases'], full: true },
  ...FIELDS.map(([k, n]) => ({ id: k, title: n + (k === 'credit' || k === 'debit' ? ' اليومي' : ' اليومية'), keys: [k] })),
  { id: 'wbalance', title: 'تطور رصيد المحفظة', keys: ['walletClosing'], line: true, full: true, wallet: true },
  { id: 'win', title: 'الوارد اليومي للمحفظة', keys: ['walletIn'], wallet: true },
  { id: 'wout', title: 'الصادر اليومي للمحفظة', keys: ['walletOut'], wallet: true }
];
const NAMES = { ...Object.fromEntries(FIELDS), closing: 'الرصيد النقدي', ...Object.fromEntries(WFIELDS), walletClosing: 'رصيد المحفظة' };
const compact = (v) => (Math.abs(v) >= 1e6 ? nf.format(v / 1e6) + ' مليون' : nf.format(v));

const chartHtml = (c) => `<div class="card ${c.full ? 'full' : ''}"><div class="chart-head"><h2>${c.title}</h2>
  <select data-c="${c.id}" aria-label="فترة رسم ${c.title}"><option value="7">آخر 7 أيام</option><option value="30" selected>آخر 30 يوماً</option><option value="90">آخر 90 يوماً</option><option value="365">آخر سنة</option><option value="all">كل الأيام</option><option value="custom">فترة محددة</option></select>
  <div class="custom" hidden><input type="date" aria-label="من"><input type="date" aria-label="إلى"></div></div><div class="plot"><canvas role="img" aria-label="${c.title}. القيم كاملة في سجل الأيام."></canvas></div></div>`;
for (const w of [false, true]) $(w ? 'chartsW' : 'charts').innerHTML = CHARTS.filter((c) => !!c.wallet === w).map(chartHtml).join('');
CHARTS.forEach((c) => {
  const card = document.querySelector(`[data-c="${c.id}"]`).closest('.card'), sel = card.querySelector('select'), box = card.querySelector('.custom'), [a, b] = box.children;
  c.range = () => {
    if (!data.rows.length) return [];
    if (sel.value === 'custom') return data.rows.filter((r) => (!a.value || r.date >= a.value) && (!b.value || r.date <= b.value));
    if (sel.value === 'all') return data.rows;
    const from = addDays(data.rows[data.rows.length - 1].date, 1 - Number(sel.value));
    return data.rows.filter((r) => r.date >= from);
  };
  sel.onchange = () => { box.hidden = sel.value !== 'custom'; draw(c); }; a.onchange = b.onchange = () => draw(c);
  c.chart = new Chart(card.querySelector('canvas'), {
    type: c.line ? 'line' : 'bar',
    data: { labels: [], datasets: c.keys.map((k) => ({ label: NAMES[k], data: [], backgroundColor: c.line ? C[k] + '1a' : C[k], borderColor: C[k], borderWidth: c.line ? 2 : 0, fill: !!c.line, tension: 0, pointHoverRadius: 5, pointBackgroundColor: C[k], pointBorderColor: '#fff', pointBorderWidth: 2, borderRadius: 4, maxBarThickness: 24, categoryPercentage: .75, barPercentage: .92 })) },
    options: {
      maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 14, callback(v) { return dmy(this.getLabelForValue(v)).slice(0, 5); } } }, y: { beginAtZero: !c.line, border: { display: false }, grid: { color: '#e6ecee' }, ticks: { maxTicksLimit: 6, callback: compact } } },
      plugins: { legend: { display: c.keys.length > 1, rtl: true, labels: { boxWidth: 12, boxHeight: 12 } }, tooltip: { rtl: true, textDirection: 'rtl', callbacks: { title: (t) => longDate(t[0].label), label: (t) => ` ${t.dataset.label}: ${money(t.raw)} ${data.currency}` } } }
    }
  });
});
function draw(c) {
  const rows = c.range().filter((r) => !c.wallet || r.walletClosing !== null); c.chart.data.labels = rows.map((r) => r.date);
  c.keys.forEach((k, i) => { c.chart.data.datasets[i].data = rows.map((r) => r[k] ?? (c.wallet ? 0 : null)); if (c.line) c.chart.data.datasets[i].pointRadius = rows.length > 45 ? 0 : 4; });
  c.chart.update();
}

function renderDashboard() {
  const last = data.rows[data.rows.length - 1];
  $('balance').innerHTML = `${num(data.currentBalance)} <span class="cur">${esc(data.currency)}</span>`;
  $('updated').textContent = last ? `حتى ${longDate(last.date)}` + (data.lastUpdate ? ` · آخر تحديث ${dmy(data.lastUpdate.slice(0, 10))} ${data.lastUpdate.slice(11, 16)}` : '') : 'لا توجد أيام مسجلة بعد';
  $('lastTitle').textContent = last ? 'آخر يوم مسجل: ' + longDate(last.date) : 'آخر يوم مسجل';
  $('lastDay').innerHTML = last ? cashStats(last) : '';
  const w = data.wallet, wl = w && data.rows.find((r) => r.date === w.lastDate);
  $('wBalance').innerHTML = w ? `${num(w.balance)} <span class="cur">${esc(data.currency)}</span>` : '—';
  $('wUpdated').textContent = !w ? 'لم يُدخل الرصيد الافتتاحي بعد' : wl ? `حتى ${longDate(wl.date)} · آخر تحديث ${dmy(w.lastUpdate.slice(0, 10))} ${w.lastUpdate.slice(11, 16)}` : `رصيد افتتاحي بتاريخ ${dmy(w.startDate)}`;
  $('wNote').textContent = !w ? 'تظهر حركة المحفظة بعد إدخال رصيدها الافتتاحي من الإعدادات في لوحة الإدارة.' : wl ? 'آخر يوم مسجل للمحفظة: ' + longDate(wl.date) : 'لا توجد حركات محفظة مسجلة بعد.';
  $('wLast').innerHTML = wl ? stats([['وارد آخر يوم', opt(wl.walletIn)], ['صادر آخر يوم', opt(wl.walletOut)], ['صافي حركة آخر يوم', opt(wl.walletNet, true)], ['رصيد المحفظة الحالي', num(w.balance), 'strong wallet']]) : '';
  $('wCharts').hidden = !w || !data.rows.some((r) => r.walletClosing !== null);
  CHARTS.forEach(draw);
}
function renderLog() {
  const day = $('fDay').value, from = $('fFrom').value, to = $('fTo').value;
  let rows = data.rows.filter((r) => (day ? r.date === day : (!from || r.date >= from) && (!to || r.date <= to)));
  const total = rows.length; if ($('fSort').value === 'desc') rows = rows.slice().reverse();
  $('logCount').textContent = total ? `عدد الأيام: ${total}` : 'لا توجد أيام مسجلة بهذا التحديد.';
  $('logTable').innerHTML = dayHead('<th></th>') + '<tbody>' +
    rows.slice(0, shown).map((r) => `<tr><td>${dayName(r.date)} <span class="num">${dmy(r.date)}</span></td>${dayCells(r)}<td><button type="button" class="btn light small" data-day="${r.date}">تفاصيل</button></td></tr>`).join('') + '</tbody>';
  $('more').hidden = total <= shown;
}
function renderReport() {
  const p = period(data, $('rFrom').value, $('rTo').value);
  $('rSummary').innerHTML = '<div class="group">النقدية</div>' + stats([['الرصيد الابتدائي', num(data.openingBalance ?? 0)], ['رصيد أول الفترة', num(p.start)], ...FIELDS.map(([k, n]) => ['إجمالي ' + n, num(p.totals[k])]), ['صافي حركة الفترة', num(p.totals.net, true), 'strong'], ['الرصيد النهائي للفترة', num(p.end), 'strong'], ['عدد الأيام', num(p.rows.length)]])
    + '<div class="group wallet-ink">المحفظة الإلكترونية</div>' + stats([['رصيد أول الفترة', opt(p.wStart)], ['إجمالي الوارد', opt(p.wStart === null ? null : p.totals.walletIn)], ['إجمالي الصادر', opt(p.wStart === null ? null : p.totals.walletOut)], ['صافي حركة المحفظة', opt(p.wStart === null ? null : p.totals.walletNet, true), 'strong wallet'], ['رصيد المحفظة نهاية الفترة', opt(p.wEnd), 'strong wallet']]);
  $('xlsx').disabled = $('pdf').disabled = !p.rows.length;
}
function render() { $('project').textContent = document.title = data.projectName; renderDashboard(); renderLog(); renderReport(); }

['fDay', 'fFrom', 'fTo', 'fSort'].forEach((i) => { $(i).onchange = () => { shown = 60; if (data) renderLog(); }; });
$('fClear').onclick = () => { ['fDay', 'fFrom', 'fTo'].forEach((i) => { $(i).value = ''; }); if (data) renderLog(); };
$('more').onclick = () => { shown += 120; renderLog(); };
$('logTable').onclick = (e) => { const d = e.target.dataset.day; if (!d) return; $('dlgTitle').textContent = longDate(d); $('dlgBody').innerHTML = dayStats(data.rows.find((r) => r.date === d)); $('dayDlg').showModal(); };
$('rFrom').onchange = $('rTo').onchange = () => data && renderReport();
document.querySelectorAll('[data-range]').forEach((b) => { b.onclick = () => {
  if (!data) return; const m = data.today.slice(0, 8) + '01', k = b.dataset.range, pe = addDays(m, -1);
  $('rFrom').value = k === 'all' ? '' : k === 'month' ? m : pe.slice(0, 8) + '01'; $('rTo').value = k === 'prev' ? pe : k === 'month' ? data.today : ''; renderReport();
}; });
async function download(btn, make, ext, type) {
  btn.disabled = true; $('rMsg').textContent = 'جارٍ تجهيز الملف…';
  try { const p = period(data, $('rFrom').value, $('rTo').value); saveFile(await make(data, p), `${fileName(p)}.${ext}`, type); $('rMsg').textContent = 'تم تجهيز الملف.'; }
  catch (e) { console.error(e); $('rMsg').textContent = 'تعذر إنشاء الملف: ' + e.message; }
  btn.disabled = false;
}
$('xlsx').onclick = (e) => download(e.target, makeXlsx, 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
$('pdf').onclick = (e) => download(e.target, makePdf, 'pdf', 'application/pdf');

async function refresh() {
  try {
    data = await api(); try { localStorage.setItem(CACHE, JSON.stringify(data)); } catch { /* التخزين المحلي غير متاح */ }
    notice(data.live ? '' : 'النظام تحت التجهيز: الأرصدة المعروضة لم تُعتمد بعد.'); render();
  } catch (e) { notice(e.message + (data ? ' الأرقام المعروضة هي آخر نسخة محفوظة على هذا الجهاز.' : ''), 'bad'); }
}
addEventListener('hashchange', () => showTab(TABS, 'dashboard')); showTab(TABS, 'dashboard');
try { data = JSON.parse(localStorage.getItem(CACHE)); } catch { data = null; }
if (data) { render(); notice('جارٍ تحديث الأرقام…'); } else notice('جارٍ تحميل البيانات…');
refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 180000);
