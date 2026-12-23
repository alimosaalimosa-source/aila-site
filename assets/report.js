// report.js — ملفات Excel و PDF. تُنشأ داخل المتصفح، والمكتبات تُحمَّل عند أول استخدام فقط.
'use strict';
const loadScript = (() => { const p = {}; return (src) => (p[src] ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete p[src]; no(new Error('تعذر تحميل ' + src)); }; document.head.append(s); })); })();
function saveFile(data, name, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
/** بيانات فترة: رصيد أول الفترة = رصيد آخر يوم قبلها */
function period(data, from, to) {
  const rows = data.rows.filter((r) => (!from || r.date >= from) && (!to || r.date <= to));
  const before = from ? data.rows.filter((r) => r.date < from) : [];
  const start = before.length ? before[before.length - 1].closing : (data.openingBalance ?? 0);
  const t = { net: sumOf(rows, 'net'), walletNet: sumOf(rows, 'walletNet') }; [...FIELDS, ...WFIELDS].forEach(([k]) => { t[k] = sumOf(rows, k); });
  // المحفظة: null = غير مفعّلة أو الفترة كلها قبل بدايتها
  const w = data.wallet, wr = rows.filter((r) => r.walletClosing !== null), wb = before.filter((r) => r.walletClosing !== null);
  const wStart = !w || (!wr.length && !wb.length) ? null : wb.length ? wb[wb.length - 1].walletClosing : w.openingBalance;
  return { wStart, wEnd: wStart === null ? null : wr.length ? wr[wr.length - 1].walletClosing : wStart, rows, start, end: rows.length ? rows[rows.length - 1].closing : start, totals: t, from: from || (rows[0] || {}).date || '', to: to || (rows[rows.length - 1] || {}).date || '' };
}
const fileName = (p) => `حسابات-${p.from}_${p.to}`;
const HEAD = ['التاريخ', ...FIELDS.map((f) => f[1]), 'صافي الحركة', 'الرصيد'];
const WHEAD = [...WFIELDS.map((f) => f[1]), 'صافي المحفظة', 'رصيد المحفظة'];
const MF = '#,##0.00;[Red]-#,##0.00';

async function makeXlsx(data, p, extra) {
  await loadScript('assets/vendor/exceljs.min.js');
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('الحسابات', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 6 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToHeight: 0 } });
  const notes = !!extra, cols = [...HEAD, ...WHEAD, ...(notes ? ['ملاحظات'] : [])];
  ws.columns = cols.map((_, i) => ({ width: i === 12 ? 40 : 16 }));
  ws.addRow([data.projectName]).font = { bold: true, size: 15 };
  ws.addRow([`الفترة من ${dmy(p.from)} إلى ${dmy(p.to)} (${data.currency})`]);
  const pad = Array(6).fill(null), W = data.wallet;
  ws.addRow(['الرصيد النقدي الابتدائي', data.openingBalance ?? 0, ...pad, 'الرصيد الافتتاحي للمحفظة', W ? W.openingBalance : 'غير مفعّلة']);
  ws.addRow(['نقدية أول الفترة', p.start, ...pad, 'محفظة أول الفترة', p.wStart]);
  let wPrev = 'J4';
  ws.addRow([]);
  const h = ws.addRow(cols); h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.col >= 9 && c.col <= 12 ? 'FF5B3A8C' : 'FF0F4C5C' } }; c.alignment = { horizontal: 'center' }; });
  p.rows.forEach((r, i) => {
    const n = 7 + i, wOn = r.walletClosing !== null, wHas = r.walletNet !== null;
    const wc = [r.walletIn, r.walletOut, wHas ? { formula: `I${n}-J${n}`, result: r.walletNet } : null, wOn ? { formula: `${wPrev}+I${n}-J${n}`, result: r.walletClosing } : null];
    if (wOn) wPrev = 'L' + n;
    ws.addRow([utc(r.date), r.sales, r.purchases, r.expenses, r.credit, r.debit,
      { formula: `B${n}-C${n}-D${n}-E${n}+F${n}`, result: r.net }, { formula: `${i ? 'H' + (n - 1) : 'B4'}+G${n}`, result: r.closing }, ...wc, ...(notes ? [r.notes] : [])]);
  });
  const end = 6 + p.rows.length, f = (c, v) => ({ formula: `SUM(${c}7:${c}${end})`, result: v });
  const t = ws.addRow(['الإجمالي', f('B', p.totals.sales), f('C', p.totals.purchases), f('D', p.totals.expenses), f('E', p.totals.credit), f('F', p.totals.debit), f('G', p.totals.net), { formula: `H${end}`, result: p.end },
    ...(p.wStart === null ? [] : [f('I', p.totals.walletIn), f('J', p.totals.walletOut), f('K', p.totals.walletNet), { formula: wPrev, result: p.wEnd }])]);
  t.font = { bold: true }; t.eachCell((c) => { c.border = { top: { style: 'medium' } }; });
  ws.addRow(['الرصيد النقدي النهائي', { formula: `H${end}`, result: p.end }, ...pad, ...(p.wStart === null ? [] : ['رصيد المحفظة النهائي', { formula: wPrev, result: p.wEnd }])]).font = { bold: true };
  ws.eachRow((row, n) => row.eachCell((c, k) => { if (k > 1 && k < 13 && n !== 6) c.numFmt = MF; }));
  for (let n = 7; n <= end; n++) { ws.getCell(n, 1).numFmt = 'yyyy-mm-dd'; ws.getCell(n, 1).alignment = { horizontal: 'right' }; }
  if (extra) for (const [name, head, rows] of extra) {
    const s = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] }); s.columns = head.map(() => ({ width: 28 })); s.addRow(head).font = { bold: true }; rows.forEach((r) => s.addRow(r));
  }
  return wb.xlsx.writeBuffer();
}

async function makePdf(data, p) {
  await Promise.all([loadScript('assets/vendor/pdf-lib.min.js'), loadScript('assets/vendor/fontkit.min.js')]);
  const { PDFDocument, rgb } = PDFLib, get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('تعذر تحميل الخط'); return r.arrayBuffer(); };
  const [fr, fb] = await Promise.all([get('assets/fonts/Tajawal-Regular.ttf'), get('assets/fonts/Tajawal-Bold.ttf')]);
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit); doc.setTitle(`${data.projectName} ${p.from} - ${p.to}`);
  const R = await doc.embedFont(fr), B = await doc.embedFont(fb);
  const ink = rgb(.09, .15, .17), brand = rgb(.06, .3, .36), red = rgb(.75, .15, .15), white = rgb(1, 1, 1), gray = rgb(.36, .42, .44), W = 841.89, H = 595.28, violet = rgb(.36, .23, .55), M = 30;
  let page, y;
  // الخط يشكّل الحروف العربية ويعكس كل مقطع عربي؛ هنا نرتب المقاطع نفسها (عربي/أرقام) من اليمين لليسار
  const runs = (s) => String(s).match(/[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)*|[^\u0600-\u06FF\s]+(?:\s+[^\u0600-\u06FF\s]+)*|\s+/g) || [];
  const width = (s, f, z) => runs(s).reduce((a, r) => a + f.widthOfTextAtSize(r, z), 0);
  function text(s, right, yy, z, f = R, color = ink) { let x = right; for (const r of runs(s)) { x -= f.widthOfTextAtSize(r, z); page.drawText(r, { x, y: yy, size: z, font: f, color }); } }
  function fit(s, f, z, max) { while (z > 5 && width(s, f, z) > max) z -= .25; return z; }
  const cw = [62, 66, 66, 62, 62, 62, 66, 70, 66, 66, 64, 69.89];
  const wx = M + cw.slice(8).reduce((a, b) => a + b, 0); // حد أعمدة المحفظة
  function cells(vals, f, color, bg, wbg) {
    if (bg) page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: bg });
    if (wbg) page.drawRectangle({ x: M, y: y - 6, width: wx - M, height: 20, color: wbg });
    let right = W - M;
    vals.forEach((v, i) => { const s = typeof v === 'number' ? nf.format(v) : v ?? '-', z = fit(s, f, 9.5, cw[i] - 6); text(s, right - (cw[i] - width(s, f, z)) / 2, y, z, f, typeof v === 'number' && v < 0 ? red : color); right -= cw[i]; });
    page.drawLine({ start: { x: M, y: y - 6 }, end: { x: W - M, y: y - 6 }, thickness: .5, color: rgb(.86, .89, .9) });
    page.drawLine({ start: { x: wx, y: y - 6 }, end: { x: wx, y: y + 14 }, thickness: 1.2, color: violet }); y -= 20;
  }
  const head = () => cells([...HEAD, ...WHEAD], B, white, brand, violet);
  const add = () => { page = doc.addPage([W, H]); y = H - 45; };
  add(); text(data.projectName, W - M, y, fit(data.projectName, B, 18, W - 2 * M), B, brand); y -= 22;
  text(`تقرير الحسابات من ${dmy(p.from)} إلى ${dmy(p.to)}`, W - M, y, 11, R, gray); y -= 26;
  let right = W - M; const top = y;
  const line = (k, v, f = R) => { text(k, right, y, 11, f); text(nf.format(v), right - 170, y, 11, B, v < 0 ? red : ink); y -= 17; };
  text('النقدية', right, y, 13, B, brand); y -= 19;
  line('الرصيد الابتدائي', data.openingBalance ?? 0); line('رصيد أول الفترة', p.start);
  FIELDS.forEach(([k, n]) => line('إجمالي ' + n, p.totals[k])); line('صافي حركة الفترة', p.totals.net); line('الرصيد النقدي النهائي', p.end, B);
  const low = y; y = top; right = W / 2 - 20;
  text('المحفظة الإلكترونية', right, y, 13, B, violet); y -= 19;
  if (p.wStart === null) text(data.wallet ? 'لا توجد بيانات محفظة في هذه الفترة' : 'لم يُدخل الرصيد الافتتاحي للمحفظة', right, y, 11, R, gray);
  else { line('الرصيد الافتتاحي', data.wallet.openingBalance); line('رصيد أول الفترة', p.wStart); line('إجمالي الوارد', p.totals.walletIn); line('إجمالي الصادر', p.totals.walletOut); line('صافي حركة المحفظة', p.totals.walletNet); line('رصيد المحفظة النهائي', p.wEnd, B); }
  y = low;
  y -= 12; head();
  p.rows.forEach((r, i) => { if (y < 60) { add(); head(); } cells([dmy(r.date), ...FIELDS.map(([k]) => r[k]), r.net, r.closing, r.walletIn, r.walletOut, r.walletNet, r.walletClosing], R, ink, i % 2 ? rgb(.965, .975, .98) : null); });
  if (y < 60) { add(); head(); }
  cells(['الإجمالي', ...FIELDS.map(([k]) => p.totals[k]), p.totals.net, p.end, ...(p.wStart === null ? [null, null, null, null] : [p.totals.walletIn, p.totals.walletOut, p.totals.walletNet, p.wEnd])], B, ink, rgb(.87, .92, .93));
  const pages = doc.getPages(); pages.forEach((q, i) => { page = q; text(`صفحة ${i + 1} من ${pages.length}`, W / 2 + 30, 24, 9, R, gray); text(`المبالغ بالجنيه المصري`, W - M, 24, 9, R, gray); });
  return doc.save();
}
