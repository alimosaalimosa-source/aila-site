'use strict';
const TABS = ['entry', 'days', 'import', 'settings', 'audit'], KEY = 'ledger_session';
let session = null, st = null, editing = null, lastImport = null;
try { session = JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY)); } catch { session = null; }
function keep(s) {
  session = s; localStorage.removeItem(KEY); sessionStorage.removeItem(KEY);
  if (s) (s.remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
}
async function call(action, body, ms) {
  try { return await api({ ...body, action, token: session && session.token }, ms); }
  catch (e) { if (e.code === 'AUTH') { keep(null); showLogin(e.message); } throw e; }
}
/** يشغّل عملية مع تعطيل الزر وإظهار الرسالة في مكانها */
async function run(btn, msg, fn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = 'لحظة…'; msg.className = 'msg'; msg.textContent = '';
  try { const t = await fn(); if (t) { msg.className = 'msg good'; msg.textContent = t; } return true; }
  catch (e) { if (!e.code) console.error(e); msg.textContent = e.message; return false; }
  finally { btn.disabled = false; btn.textContent = old; }
}
function onSubmit(id, fn) { const f = $(id); f.addEventListener('submit', (e) => { e.preventDefault(); run(f.querySelector('.btn'), f.querySelector('.msg'), () => fn(f)); }); }
function ask(title, html, yes) {
  $('cfTitle').textContent = title; $('cfBody').innerHTML = html; $('cfYes').textContent = yes;
  return new Promise((ok) => { const d = $('confirm'); let v = false; $('cfYes').onclick = () => { v = true; d.close(); }; $('cfNo').onclick = () => d.close(); d.onclose = () => ok(v); d.showModal(); });
}
const val = (f, n) => f.elements[n].value;

/* الدخول */
function showLogin(msg) { TABS.forEach((t) => { $(t).hidden = true; }); $('nav').hidden = $('logout').hidden = true; $('login').hidden = false; notice(msg || ''); }
onSubmit('loginForm', async (f) => {
  const remember = f.elements.remember.checked;
  const r = await api({ action: 'login', username: val(f, 'username'), password: val(f, 'password'), remember });
  f.elements.password.value = ''; keep({ token: r.token, user: r.user, remember }); await start();
});
$('logout').onclick = () => { keep(null); st = null; showLogin(); };
async function start() { st = (await call('state')).state; $('login').hidden = true; $('nav').hidden = $('logout').hidden = false; notice(''); refreshAll(); newEntry(); route(); }
function route() { if (!st) return; const id = showTab(TABS, st.live ? 'entry' : 'import'); if (id === 'audit') loadAudit(); }
addEventListener('hashchange', route);
function refreshAll() { renderDays(); renderImport(); renderSettings(); renderBanner(); }
function setState(r) { st = r.state; refreshAll(); }
function renderBanner() {
  $('photoBox').hidden = !st.imageReading;
  if (!st.live) return notice('النظام تحت التجهيز. اعتمد البيانات السابقة أو ابدأ برصيد ابتدائي حتى يعمل إدخال الأيام.');
  const c = st.reconciled; notice(c && !c.matches ? `الرصيد يوم ${dmy(c.date)} أصبح ${money(c.computed)} بينما الرصيد الذي تمت المطابقة عليه ${money(c.balance)}. السبب تعديل على الأيام السابقة أو الرصيد الابتدائي؛ راجع سجل التغييرات.` : '');
}

/* إدخال وتعديل يوم */
const ef = $('entryForm'), SIGN = { 1: 'يضاف للرصيد', '-1': 'يخصم من الرصيد' };
$('moneyFields').innerHTML = FIELDS.map(([k, n, s]) => `<label><span>إجمالي ${n}<br><span class="sign">${SIGN[s]}</span></span><input name="${k}" inputmode="decimal" autocomplete="off" placeholder="0"></label>`).join('');
$('walletFields').innerHTML = WFIELDS.map(([k, n, s]) => `<label><span>إجمالي ${n}<br><span class="sign">${s > 0 ? 'يضاف لرصيد المحفظة' : 'يخصم من رصيد المحفظة'}</span></span><input name="${k}" inputmode="decimal" autocomplete="off" placeholder="0"></label>`).join('');
const walletOn = (d) => !!st.wallet && d >= st.wallet.startDate;
function newEntry() {
  clearPhoto();
  editing = null; ef.reset(); $('entryTitle').textContent = 'إدخال بيانات يوم جديد'; $('cancelEdit').hidden = true;
  const last = st.rows[st.rows.length - 1], next = last ? addDays(last.date, 1) : st.startDate || st.today;
  ef.elements.date.min = st.startDate; ef.elements.date.max = st.today; ef.elements.date.value = next <= st.today ? next : st.today; preview();
}
function editEntry(date) {
  const r = st.rows.find((x) => x.date === date); if (!r) return;
  clearPhoto();
  editing = { date, version: r.updatedAt }; ef.reset(); ef.querySelector('.msg').textContent = '';
  FIELDS.forEach(([k]) => { ef.elements[k].value = money(r[k]); }); WFIELDS.forEach(([k]) => { ef.elements[k].value = r[k] === null ? '' : money(r[k]); }); ef.elements.notes.value = r.notes; ef.elements.date.min = st.startDate; ef.elements.date.max = st.today; ef.elements.date.value = date;
  $('entryTitle').textContent = 'تعديل يوم ' + longDate(date); $('cancelEdit').hidden = false; preview(); location.hash = '#entry';
}
function preview() {
  const d = val(ef, 'date'), v = {}; let bad = false;
  FIELDS.forEach(([k]) => { const x = parseMoney(val(ef, k)); v[k] = x; const wrong = Number.isNaN(x) || x < 0; ef.elements[k].setAttribute('aria-invalid', wrong); ef.elements[k].style.borderColor = wrong ? 'var(--neg)' : ''; bad ||= wrong; });
  $('weekday').textContent = d ? dayName(d) : '';
  $('dup').hidden = !st.rows.some((r) => r.date === d) || !!(editing && editing.date === d);
  const net = bad ? NaN : FIELDS.reduce((a, [k, , s]) => a + s * cents(v[k]), 0) / 100;
  const before = st.rows.filter((r) => r.date < d && !(editing && r.date === editing.date));
  // رصيد ما قبل اليوم = الابتدائي + صافي كل الأيام السابقة له
  const base = (cents(st.openingBalance || 0) + before.reduce((a, r) => a + cents(r.net), 0)) / 100;
  $('pvNet').innerHTML = bad ? '—' : num(net, true); $('pvClose').innerHTML = bad || !d ? '—' : num((cents(base) + cents(net)) / 100);
  const w = st.wallet, on = !!w && d >= w.startDate; let wbad = false;
  $('walletOff').hidden = on; $('walletFields').hidden = $('walletPv').hidden = !on;
  $('walletOff').textContent = !w ? 'أدخل الرصيد الافتتاحي للمحفظة من «الإعدادات» لتفعيل هذا القسم.' : `المحفظة تبدأ من ${dmy(w.startDate)}.`;
  if (!on) { checkPhoto(); return; }
  const wn = WFIELDS.reduce((acc, [k, , s]) => { const x = parseMoney(val(ef, k)), wrong = Number.isNaN(x) || x < 0; ef.elements[k].style.borderColor = wrong ? 'var(--neg)' : ''; wbad ||= wrong; return acc + s * cents(x); }, 0);
  const wb = cents(w.openingBalance) + before.filter((r) => r.date >= w.startDate).reduce((acc, r) => acc + cents(r.walletNet || 0), 0);
  $('pvWNet').innerHTML = wbad ? '—' : num(wn / 100, true); $('pvWClose').innerHTML = wbad ? '—' : num((wb + wn) / 100);
  checkPhoto();
}
ef.addEventListener('input', (e) => { if (e.target.name) { pending.delete(e.target.name); e.target.classList.remove('unclear', 'fromphoto'); } if (e.target.id !== 'photo' && e.target.id !== 'photoDay') preview(); });
$('dupOpen').onclick = () => editEntry(val(ef, 'date')); $('cancelEdit').onclick = () => { newEntry(); location.hash = '#days'; };
onSubmit('entryForm', async (f) => {
  if (val(f, 'sales').trim() === '') { f.elements.sales.focus(); throw new ApiError('INVALID', 'أدخل إجمالي المبيعات (اكتب 0 إذا لم توجد).'); }
  if (pending.size) { ef.elements[[...pending][0]].focus(); throw new ApiError('INVALID', 'اكتب القيم المميزة بالأصفر أولاً: ' + [...pending].map((k) => PNAME[k]).join('، ') + '. لم تكن واضحة في الصورة.'); }
  const entry = { date: val(f, 'date'), notes: val(f, 'notes') }; FIELDS.forEach(([k]) => { entry[k] = val(f, k).trim() || '0'; });
  if (walletOn(entry.date)) WFIELDS.forEach(([k]) => { entry[k] = val(f, k).trim() || '0'; });
  const was = editing;
  setState(was ? await call('update', { entry, originalDate: was.date, version: was.version }) : await call('add', { entry }));
  const r = st.rows.find((x) => x.date === entry.date); newEntry();
  return `${was ? 'تم تعديل' : 'تم حفظ'} يوم ${longDate(entry.date)}. رصيد نهاية اليوم ${money(r.closing)}، والرصيد النقدي الحالي ${money(st.currentBalance)} ${st.currency}` + (st.wallet ? `، ورصيد المحفظة ${money(st.wallet.balance)} ${st.currency}.` : '.');
});

/* تعبئة من صورة: تملأ الخانات فقط، والحفظ بعد مراجعة المستخدم */
let photoDays = [], stated = null, photoUrl = '';
const pending = new Set(), PNAME = { ...Object.fromEntries(FIELDS), ...Object.fromEntries(WFIELDS), date: 'التاريخ' };
function clearPhoto() {
  pending.clear(); photoDays = []; stated = null; if (photoUrl) URL.revokeObjectURL(photoUrl); photoUrl = '';
  ef.querySelectorAll('.unclear,.fromphoto').forEach((x) => x.classList.remove('unclear', 'fromphoto'));
  $('photoOut').hidden = $('photoCheck').hidden = true; $('photoMsg').textContent = ''; $('photo').value = '';
}
$('photoBtn').onclick = () => $('photo').click();
async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .92).split(',')[1];
}
$('photo').onchange = async () => {
  const file = $('photo').files[0]; if (!file) return;
  clearPhoto(); const msg = $('photoMsg'), save = ef.querySelector('.actions .btn'); $('photoBtn').disabled = save.disabled = true; msg.textContent = 'جارٍ قراءة الصورة… قد تستغرق حتى دقيقة.';
  try {
    let image; try { image = await shrink(file); } catch { throw new ApiError('INVALID', 'تعذر فتح الصورة. استخدم صورة JPG أو PNG.'); }
    const r = await call('readImage', { image, mediaType: 'image/jpeg' }, 150000);
    photoDays = r.days; photoUrl = URL.createObjectURL(file); $('photoImg').src = $('photoLink').href = photoUrl;
    $('photoDay').innerHTML = photoDays.map((d, i) => `<option value="${i}">${d.date ? esc(longDate(d.date)) : 'تاريخ غير واضح'}</option>`).join(''); $('photoDayBox').hidden = photoDays.length < 2;
    const want = val(ef, 'date'), same = photoDays.findIndex((d) => d.date === want), i = same >= 0 ? same : photoDays.length - 1;
    $('photoDay').value = i; $('photoOut').hidden = false; fillPhoto(i);
  } catch (e) { if (!e.code) console.error(e); msg.textContent = e.message; }
  finally { $('photoBtn').disabled = save.disabled = false; $('photo').value = ''; }
};
$('photoDay').onchange = () => fillPhoto(Number($('photoDay').value));
function fillPhoto(i) {
  const d = photoDays[i], on = walletOn(d.date || val(ef, 'date')); pending.clear(); stated = d.values;
  if (d.date && !editing) ef.elements.date.value = d.date;
  [...FIELDS, ...(on ? WFIELDS : [])].forEach(([k]) => {
    const x = ef.elements[k], has = k in d.values, bad = d.unclear.includes(k); x.value = has ? money(d.values[k]) : '';
    x.classList.toggle('fromphoto', has); x.classList.toggle('unclear', bad); if (bad) pending.add(k);
  });
  const dx = ef.elements.date, noDate = !d.date && !editing; dx.classList.toggle('unclear', noDate);
  const missing = FIELDS.filter(([k]) => !(k in d.values) && !d.unclear.includes(k)).map((f) => f[1]);
  $('photoMsg').textContent = 'راجع كل رقم مع الصورة قبل الحفظ.' + (noDate ? ' التاريخ غير ظاهر في الصورة، تأكد منه.' : '') + (editing && d.date && d.date !== editing.date ? ` تاريخ الصورة ${dmy(d.date)} يختلف عن اليوم الذي تعدّله.` : '')
    + (pending.size ? ' اكتب بنفسك القيم المميزة بالأصفر.' : '') + (missing.length ? ` غير موجود في الصورة وسيُحسب 0: ${missing.join('، ')}.` : '');
  preview();
}
/** يقارن الرصيد المكتوب في الصورة بالمحسوب من الخانات الحالية */
function checkPhoto() {
  const out = [], read = (id) => Number($(id).textContent.replace(/,/g, '').replace('−', '-').replace('+', ''));
  if (stated && !pending.size) {
    if ('closing' in stated && cents(read('pvClose')) !== cents(stated.closing)) out.push(`الرصيد النقدي في الصورة ${money(stated.closing)} والمحسوب ${$('pvClose').textContent}.`);
    if ('walletClosing' in stated && walletOn(val(ef, 'date')) && cents(read('pvWClose')) !== cents(stated.walletClosing)) out.push(`رصيد المحفظة في الصورة ${money(stated.walletClosing)} والمحسوب ${$('pvWClose').textContent}.`);
  }
  $('photoCheck').hidden = !out.length; $('photoCheck').textContent = out.length ? out.join(' ') + ' راجع الأرقام قبل الحفظ.' : '';
}

/* الأيام */
function renderDays() {
  const a = $('dFrom').value, b = $('dTo').value, rows = st.rows.filter((r) => (!a || r.date >= a) && (!b || r.date <= b)).reverse();
  $('daysTable').innerHTML = dayHead('<th>ملاحظات</th><th></th>') + '<tbody>' + rows.map((r) => `<tr><td>${dayName(r.date)} <span class="num">${dmy(r.date)}</span></td>${dayCells(r)}<td class="vals">${esc(r.notes)}</td><td><button type="button" class="btn light small" data-edit="${r.date}" ${st.live ? '' : 'disabled'}>تعديل</button> <button type="button" class="btn light small" data-del="${r.date}">حذف</button></td></tr>`).join('') + '</tbody>';
}
$('dFrom').onchange = $('dTo').onchange = () => renderDays();
$('daysTable').onclick = async (e) => {
  const b = e.target; if (b.dataset.edit) return editEntry(b.dataset.edit); if (!b.dataset.del) return;
  const r = st.rows.find((x) => x.date === b.dataset.del);
  if (!(await ask('حذف يوم ' + longDate(r.date) + '؟', `<dl class="stats">${dayStats(r)}</dl><p>سيُعاد حساب أرصدة كل الأيام التالية. القيم المحذوفة تبقى في سجل التغييرات.</p>`, 'نعم، احذف اليوم'))) return;
  run(b, $('daysMsg'), async () => { setState(await call('remove', { date: r.date, version: r.updatedAt })); newEntry(); return `تم حذف يوم ${dmy(r.date)}. الرصيد الحالي ${money(st.currentBalance)}.`; });
};

/* الاستيراد */
function renderImport() {
  $('importLive').hidden = !st.live; $('importSetup').hidden = st.live; $('freshForm').hidden = st.rows.length > 0;
  const c = st.reconciled; $('recon').textContent = c ? `تمت المطابقة على رصيد ${money(c.balance)} ${st.currency} بنهاية يوم ${dmy(c.date)}.` : 'بدأ التشغيل برصيد ابتدائي بدون بيانات سابقة.';
}
$('reopen').onclick = async (e) => { if (await ask('الرجوع لوضع التجهيز؟', '<p>سيتوقف إدخال الأيام الجديدة حتى تعتمد المطابقة من جديد. لن تُحذف أي بيانات.</p>', 'نعم، ارجع للتجهيز')) run(e.target, $('importLive').querySelector('.msg'), async () => { setState(await call('reopenSetup')); }); };
const COLS = ['date', ...FIELDS.map((f) => f[0]), 'balance', 'notes'];
const toRow = (cells) => Object.fromEntries(COLS.map((c, i) => [c, cells[i] ?? '']));
const looksHeader = (cells) => !/[0-9٠-٩]/.test(cells.slice(0, 6).join(''));
$('impFile').onchange = async (e) => {
  const f = e.target.files[0], m = $('importForm').querySelector('.msg'); if (!f) return; m.className = 'msg'; m.textContent = 'جارٍ قراءة الملف…';
  try {
    await loadScript('assets/vendor/exceljs.min.js'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await f.arrayBuffer()); const lines = [];
    wb.worksheets[0].eachRow((r) => lines.push(COLS.map((_, i) => { let v = r.getCell(i + 1).value; if (v && typeof v === 'object' && !(v instanceof Date)) v = v.result ?? v.text ?? (v.richText || []).map((t) => t.text).join(''); return v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').replace(/[\t\n]/g, ' '); }).join('\t')));
    $('importForm').elements.text.value = lines.join('\n'); m.className = 'msg good'; m.textContent = `تمت قراءة ${lines.length} صف. راجعها بالأسفل ثم اضغط «فحص ومطابقة».`;
  } catch (err) { console.error(err); m.textContent = 'تعذرت قراءة الملف. تأكد أنه بصيغة xlsx.'; }
};
onSubmit('importForm', async (f) => {
  const lines = val(f, 'text').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t').map((c) => c.trim())); if (lines.length && looksHeader(lines[0])) lines.shift();
  if (!lines.length) throw new ApiError('INVALID', 'اختر ملفاً أو الصق الصفوف أولاً.');
  lastImport = { rows: lines.map(toRow), openingBalance: val(f, 'openingBalance'), pdfBalance: val(f, 'pdfBalance') };
  showReport((await call('importCheck', lastImport)).report); $('impReport').scrollIntoView({ behavior: 'smooth' });
});
function showReport(r) {
  const box = $('impReport'), warns = r.issues.filter((i) => i.level === 'warning'), errs = r.issues.filter((i) => i.level === 'error'), n = (v, s) => (v === null ? '؟' : num(v, s));
  const list = (a) => '<ul>' + a.map((i) => `<li>${i.line ? `سطر ${i.line}: ` : ''}${esc(i.message)}</li>`).join('') + '</ul>';
  box.hidden = false;
  box.innerHTML = `<h2>نتيجة المطابقة</h2><dl class="stats">${stats([['عدد الأيام', num(r.rows.length)], ['الرصيد الابتدائي', n(r.opening)], ['الرصيد المحسوب', n(r.computed)], ['الرصيد في الملف', n(r.pdfBalance)], ['الفرق', n(r.diff, true), 'strong']])}</dl>
  ${r.opening !== r.suggestedFromFirst && r.suggestedFromFirst !== null ? `<p>الرصيد الابتدائي حسب أول رصيد مكتوب: ${num(r.suggestedFromFirst)}</p>` : ''}${r.diff && r.suggestedFromFinal !== null ? `<p>الرصيد الابتدائي الذي يجعل الرصيد النهائي مطابقاً: ${num(r.suggestedFromFinal)}. راجعه من المصدر قبل استخدامه.</p>` : ''}
  ${errs.length ? `<div class="notice bad"><b>يجب حلها قبل الاعتماد (${errs.length})</b>${list(errs)}</div>` : '<div class="notice good">كل القيم واضحة والرصيد النهائي مطابق.</div>'}
  ${warns.length ? `<div class="notice"><b>للمراجعة (${warns.length})</b>${list(warns)}</div>` : ''}
  <div class="scroll"><table><thead><tr><th>سطر</th><th>التاريخ</th>${FIELDS.map((f) => `<th class="n">${f[1]}</th>`).join('')}<th class="n">المحسوب</th><th class="n">المكتوب</th></tr></thead><tbody>${r.rows.map((x) => `<tr class="${x.valid ? '' : 'bad-row'}"><td>${x.line}</td><td>${x.date ? dmy(x.date) : '؟'}</td>${FIELDS.map(([k]) => `<td class="n">${n(x[k])}</td>`).join('')}<td class="n">${x.closing === null ? '' : num(x.closing)}</td><td class="n">${x.stated === null ? '' : num(x.stated)}</td></tr>`).join('')}</tbody></table></div>
  ${r.ok ? `<div class="actions">${warns.length ? '<label class="check"><input type="checkbox" id="ack"> راجعت الملاحظات وأوافق عليها</label>' : ''}<button type="button" class="btn" id="commit">اعتماد البيانات وبدء التشغيل</button></div>` : ''}<p class="msg" role="alert"></p>`;
  if (r.ok) $('commit').onclick = (e) => run(e.target, box.querySelector('.msg'), async () => {
    if ($('ack') && !$('ack').checked) throw new ApiError('INVALID', 'أكد مراجعة الملاحظات أولاً.');
    setState(await call('importCommit', { ...lastImport, acknowledged: true })); $('importForm').reset(); box.hidden = true; newEntry();
  });
}
$('importForm').addEventListener('input', () => { $('impReport').hidden = true; });
onSubmit('freshForm', async (f) => { setState(await call('startFresh', { openingBalance: val(f, 'openingBalance'), startDate: val(f, 'startDate') })); newEntry(); location.hash = '#entry'; });

/* الإعدادات */
function renderSettings() { const f = $('settingsForm').elements; f.projectName.value = st.projectName; f.openingBalance.value = st.openingBalance === null ? '' : money(st.openingBalance); f.startDate.value = st.startDate; f.startDate.max = st.today;
  f.walletOpening.value = st.wallet ? money(st.wallet.openingBalance) : ''; f.walletStart.value = st.wallet ? st.wallet.startDate : ''; f.walletStart.max = st.today; }
onSubmit('settingsForm', async (f) => {
  const o = val(f, 'openingBalance');
  if (parseMoney(o.replace('−', '-')) !== st.openingBalance && !(await ask('تعديل الرصيد الابتدائي؟', `<p>من ${num(st.openingBalance || 0)} إلى ${esc(o)}. سيتغير رصيد كل الأيام المسجلة.</p>`, 'نعم، عدّل'))) return '';
  setState(await call('saveSettings', { projectName: val(f, 'projectName'), openingBalance: o, startDate: val(f, 'startDate'), walletOpening: val(f, 'walletOpening'), walletStart: val(f, 'walletStart') })); newEntry(); return 'تم الحفظ. الرصيد النقدي الحالي ' + money(st.currentBalance) + (st.wallet ? '، ورصيد المحفظة ' + money(st.wallet.balance) : '') + '.';
});
onSubmit('pwForm', async (f) => {
  if (val(f, 'next') !== val(f, 'again')) throw new ApiError('INVALID', 'كلمتا المرور الجديدتان غير متطابقتين.');
  const r = await call('changePassword', { current: val(f, 'current'), next: val(f, 'next'), remember: session.remember }); keep({ ...session, token: r.token }); f.reset(); return 'تم التغيير. الأجهزة الأخرى ستحتاج الدخول من جديد.';
});
$('backup').onclick = (e) => run(e.target, e.target.nextElementSibling, async () => {
  const [{ state }, { entries }] = [await call('state'), await call('audit', { all: true })];
  const buf = await makeXlsx(state, period(state, '', ''), [['الإعدادات', ['البند', 'القيمة'], [['اسم المشروع', state.projectName], ['الرصيد الابتدائي', state.openingBalance], ['تاريخ البداية', state.startDate], ['الرصيد النقدي الحالي', state.currentBalance], ['الرصيد الافتتاحي للمحفظة', state.wallet ? state.wallet.openingBalance : ''], ['تاريخ بداية المحفظة', state.wallet ? state.wallet.startDate : ''], ['رصيد المحفظة الحالي', state.wallet ? state.wallet.balance : '']]], ['سجل التغييرات', ['الوقت', 'المستخدم', 'العملية', 'اليوم', 'القيم القديمة', 'القيم الجديدة'], entries.map((x) => [x.at, x.user, x.op, x.date, x.old, x.new])]]);
  saveFile(buf, `نسخة-احتياطية-${state.today}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); return 'تم تجهيز النسخة.';
});

/* سجل التغييرات */
const LABEL = { ...Object.fromEntries(FIELDS), ...Object.fromEntries(WFIELDS), 'Wallet In': 'وارد المحفظة', 'Wallet Out': 'صادر المحفظة', wallet_opening_balance: 'الرصيد الافتتاحي للمحفظة', wallet_start_date: 'تاريخ بداية المحفظة', Sales: 'المبيعات', Purchases: 'المشتريات', Expenses: 'المصروفات', Credit: 'الدائن', Debit: 'المدين', Notes: 'ملاحظات', date: 'التاريخ', notes: 'ملاحظات', project_name: 'اسم المشروع', opening_balance: 'الرصيد الابتدائي', start_date: 'تاريخ البداية', reconciled_balance: 'رصيد المطابقة', reconciled_date: 'تاريخ المطابقة', system_status: 'الحالة', user: 'المستخدم', range: 'النطاق' };
function values(json, other) {
  if (!json) return ''; let o, p = {}; try { o = JSON.parse(json); } catch { return esc(json); } try { p = JSON.parse(other); } catch { /* لا توجد قيم مقابلة */ }
  return Object.entries(o).map(([k, v]) => { const s = `${esc(LABEL[k] || k)}: <span class="num">${esc(typeof v === 'number' ? money(v) : v)}</span>`; return other && p[k] !== v ? `<b>${s}</b>` : s; }).join('، ');
}
async function loadAudit() {
  $('auditNote').textContent = 'جارٍ التحميل…';
  try { const { entries } = await call('audit'); $('auditNote').textContent = entries.length >= 300 ? 'آخر 300 عملية. السجل الكامل في تبويب Audit Log.' : `عدد العمليات: ${entries.length}`;
    $('auditTable').innerHTML = '<thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>اليوم</th><th>القيم القديمة</th><th>القيم الجديدة</th></tr></thead><tbody>' + entries.map((x) => `<tr><td class="num">${esc(x.at)}</td><td>${esc(x.user)}</td><td>${esc(x.op)}</td><td>${x.date ? esc(dmy(x.date)) : ''}</td><td class="vals">${values(x.old, x.new)}</td><td class="vals">${values(x.new, x.old)}</td></tr>`).join('') + '</tbody>';
  } catch (e) { $('auditNote').textContent = e.message; }
}

if (session) { notice('جارٍ التحميل…'); start().catch((e) => { if (e.code !== 'AUTH') { showLogin(); notice(e.message, 'bad'); } }); } else showLogin();
