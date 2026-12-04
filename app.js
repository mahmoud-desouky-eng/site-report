'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- storage (IndexedDB) ---------- */
let _db;
function db() {
  if (_db) return _db;
  _db = new Promise((res, rej) => {
    const q = indexedDB.open('site-report', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('reports', { keyPath: 'id' });
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
  return _db;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('reports', mode);
    const r = fn(t.objectStore('reports'));
    t.oncomplete = () => res(r && r.result);
    t.onerror = () => rej(t.error);
  });
}
const dbAll = () => tx('readonly', s => s.getAll());
const dbPut = r => tx('readwrite', s => s.put(r));
const dbDel = id => tx('readwrite', s => s.delete(id));

/* ---------- model ---------- */
const WEATHER = ['صافي', 'غائم', 'مغبر / عواصف ترابية', 'مطر', 'حار جدًا', 'بارد'];
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const uid = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const lastProject = () => { try { return JSON.parse(localStorage.getItem('sr_last') || 'null'); } catch (e) { return null; } };
const blankProject = () => ({ name: '', location: '', owner: '', contractor: '', consultant: '', engineer: '' });

function newReport(base, no) {
  const p = Object.assign(blankProject(), (base && base.project) || lastProject() || {});
  return {
    id: uid(), updated: Date.now(), project: p, no: no || 1, date: todayStr(), weather: 'صافي', temp: '', from: '07:00', to: '15:00',
    manpower: base ? base.manpower.map(x => ({ t: x.t, n: x.n })) : ['نجار', 'حداد', 'بنّاء', 'مبيّض', 'عامل', 'مشرف'].map(t => ({ t, n: '' })),
    equipment: base ? base.equipment.map(x => ({ t: x.t, n: x.n, s: x.s })) : ['خلاطة خرسانة', 'ونش', 'لودر'].map(t => ({ t, n: '', s: 'شغال' })),
    works: [{ d: '', l: '', q: '', u: '' }],
    materials: [{ d: '', q: '', n: '' }],
    notes: '', issues: '', safety: '', photos: [], sig: ''
  };
}

let R = null;       // current report
let reports = [];
let saveT = null;

function scheduleSave() {
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 500);
}
async function saveNow() {
  clearTimeout(saveT);
  if (!R) return;
  R.updated = Date.now();
  try { localStorage.setItem('sr_last', JSON.stringify(R.project)); } catch (e) {}
  try { await dbPut(R); } catch (e) { toast('تعذر الحفظ: ' + e.message); }
}

/* ---------- helpers ---------- */
function toast(m) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function getP(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), R); }
function setP(path, v) {
  const ks = path.split('.'); const last = ks.pop();
  const o = ks.reduce((a, k) => a[k], R); o[last] = v;
}
function fmtDate(s) {
  const [y, m, d] = (s || '').split('-').map(Number);
  if (!y) return '';
  return y + '/' + String(m).padStart(2, '0') + '/' + String(d).padStart(2, '0');
}
function dayName(s) {
  const [y, m, d] = (s || '').split('-').map(Number);
  if (!y) return '';
  try { return new Date(y, m - 1, d).toLocaleDateString('ar-EG', { weekday: 'long' }); } catch (e) { return ''; }
}
const pad3 = n => String(n).padStart(3, '0');
const nonEmpty = (o, keys) => keys.some(k => String(o[k] || '').trim() !== '');

/* ---------- views ---------- */
function show(v) {
  ['vList', 'vEdit', 'vPrev'].forEach(id => $('#' + id).classList.toggle('on', id === v));
  window.scrollTo(0, 0);
}
async function renderList() {
  reports = (await dbAll()).sort((a, b) => b.updated - a.updated);
  const el = $('#list');
  if (!reports.length) { el.innerHTML = '<div class="empty">لسه مفيش تقارير.<br>دوس «تقرير جديد» وابدأ.</div>'; }
  else el.innerHTML = reports.map(r => `
    <div class="card rep" data-id="${r.id}">
      <div class="badge">${pad3(r.no)}</div>
      <div class="m"><b>${esc(r.project.name || 'مشروع بدون اسم')}</b><small>${esc(dayName(r.date))} ${esc(fmtDate(r.date))} · ${r.photos.length} صورة</small></div>
      <button class="ghost" data-open="${r.id}">فتح</button>
      <button class="dng" data-delr="${r.id}">حذف</button>
    </div>`).join('');
  $('#btnCopy').style.display = reports.length ? '' : 'none';
}
$('#list').addEventListener('click', async e => {
  const o = e.target.closest('[data-open]'); const d = e.target.closest('[data-delr]');
  if (o) openReport(o.dataset.open);
  else if (d) {
    if (!confirm('تحذف التقرير ده نهائي؟')) return;
    await dbDel(d.dataset.delr); renderList();
  }
});
function nextNo(name) {
  const same = reports.filter(r => (r.project.name || '').trim() === (name || '').trim());
  return same.length ? Math.max(...same.map(r => Number(r.no) || 0)) + 1 : 1;
}
function startReport(base) {
  const proj = base ? base.project : lastProject();
  R = newReport(base, nextNo(proj && proj.name));
  saveNow(); openEdit(true);
}
$('#btnNew').onclick = () => startReport(null);
$('#btnCopy').onclick = () => startReport(reports[0]);
async function openReport(id) {
  R = reports.find(r => r.id === id);
  if (R) openEdit(true);
}
async function closeEdit() {
  await saveNow(); R = null; await renderList(); show('vList');
}
function openEdit(push) {
  if (push) history.pushState({ v: 'edit' }, '');
  renderForm(); show('vEdit');
}
$('#btnBack').onclick = () => history.back();
window.addEventListener('popstate', () => {
  if ($('#vPrev').classList.contains('on')) { show('vEdit'); return; }
  if ($('#vEdit').classList.contains('on')) closeEdit();
});

/* ---------- form ---------- */
function inp(path, ph, type, extra) {
  return `<input data-p="${path}" type="${type || 'text'}" placeholder="${esc(ph || '')}" value="${esc(getP(path))}" ${extra || ''}>`;
}
function totalMan() { return R.manpower.reduce((s, x) => s + (parseFloat(x.n) || 0), 0); }
function sec(title, body, count) {
  return `<details class="sec" open><summary>${title}${count != null ? `<span class="ct" ${count.id ? 'id="' + count.id + '"' : ''}>${count.v}</span>` : ''}</summary><div class="sb">${body}</div></details>`;
}
function renderForm() {
  const y = window.scrollY;
  $('#edTitle').textContent = 'تقرير رقم ' + pad3(R.no);
  const man = R.manpower.map((x, i) => `<div class="row">${inp(`manpower.${i}.t`, 'الحرفة', 'text', 'list="dlTrade"')}<input class="n" data-p="manpower.${i}.n" type="number" inputmode="numeric" placeholder="العدد" value="${esc(x.n)}"><button class="x" data-del="manpower:${i}">✕</button></div>`).join('');
  const eq = R.equipment.map((x, i) => `<div class="row">${inp(`equipment.${i}.t`, 'المعدة', 'text', 'list="dlEq"')}<input class="n" data-p="equipment.${i}.n" type="number" inputmode="numeric" placeholder="العدد" value="${esc(x.n)}"><select class="s" data-p="equipment.${i}.s">${['شغال', 'معطل', 'واقف'].map(o => `<option ${o === x.s ? 'selected' : ''}>${o}</option>`).join('')}</select><button class="x" data-del="equipment:${i}">✕</button></div>`).join('');
  const wk = R.works.map((x, i) => `<div class="card" style="background:var(--card2);padding:10px;margin-bottom:8px"><div class="row">${inp(`works.${i}.d`, 'وصف العمل (صب / تسليح / مباني ...)')}<button class="x" data-del="works:${i}">✕</button></div><div class="row">${inp(`works.${i}.l`, 'الموقع (دور / محور)')}<input class="n" data-p="works.${i}.q" inputmode="decimal" placeholder="الكمية" value="${esc(x.q)}"><input class="u" list="dlUnit" data-p="works.${i}.u" placeholder="الوحدة" value="${esc(x.u)}"></div></div>`).join('');
  const mt = R.materials.map((x, i) => `<div class="row">${inp(`materials.${i}.d`, 'خامة / اختبار (حديد، خرسانة، مكعبات)')}<input class="n" data-p="materials.${i}.q" placeholder="الكمية" value="${esc(x.q)}"><button class="x" data-del="materials:${i}">✕</button></div><div class="row" style="margin-top:-2px">${inp(`materials.${i}.n`, 'ملاحظة (رقم دفعة، نتيجة، مورد)')}</div>`).join('');
  const ph = R.photos.map((x, i) => `<div class="ph"><img src="${x.data}" alt=""><div class="c"><input data-p="photos.${i}.cap" placeholder="تعليق على الصورة" value="${esc(x.cap)}"></div><button data-del="photos:${i}">حذف</button></div>`).join('');
  $('#form').innerHTML =
    sec('بيانات التقرير', `
      <div class="g2"><div><label class="f">رقم التقرير</label>${inp('no', '', 'number', 'inputmode="numeric"')}</div><div><label class="f">التاريخ</label>${inp('date', '', 'date')}</div></div>
      <label class="f">اسم المشروع</label>${inp('project.name', 'مثال: عمارة سكنية - التجمع')}
      <label class="f">موقع المشروع</label>${inp('project.location', '')}
      <div class="g2"><div><label class="f">المالك</label>${inp('project.owner', '')}</div><div><label class="f">المقاول</label>${inp('project.contractor', '')}</div></div>
      <div class="g2"><div><label class="f">الاستشاري</label>${inp('project.consultant', '')}</div><div><label class="f">المهندس (اسمك)</label>${inp('project.engineer', '')}</div></div>
      <div class="g2"><div><label class="f">الطقس</label><select data-p="weather">${WEATHER.map(o => `<option ${o === R.weather ? 'selected' : ''}>${o}</option>`).join('')}</select></div><div><label class="f">الحرارة °م</label>${inp('temp', '', 'number', 'inputmode="numeric"')}</div></div>
      <div class="g2"><div><label class="f">بداية العمل</label>${inp('from', '', 'time')}</div><div><label class="f">نهاية العمل</label>${inp('to', '', 'time')}</div></div>`) +
    sec('العمالة', man + '<button class="add" data-add="manpower">+ حرفة</button>', { id: 'totMan', v: 'الإجمالي ' + totalMan() }) +
    sec('المعدات', eq + '<button class="add" data-add="equipment">+ معدة</button>') +
    sec('الأعمال المنفذة', wk + '<button class="add" data-add="works">+ عمل</button>') +
    sec('المواد الواردة والاختبارات', mt + '<button class="add" data-add="materials">+ بند</button>') +
    sec('ملاحظات وتعليمات المهندس', `<textarea data-p="notes" placeholder="الملاحظات على التنفيذ والتعليمات للمقاول">${esc(R.notes)}</textarea>`) +
    sec('المعوقات والتأخيرات', `<textarea data-p="issues" placeholder="أي معوقات أو تأخيرات أو نواقص">${esc(R.issues)}</textarea>`) +
    sec('السلامة والصحة المهنية', `<textarea data-p="safety" placeholder="ملاحظات السلامة (اختياري)">${esc(R.safety)}</textarea>`) +
    sec('الصور', `<div class="acts" style="margin:0"><button class="pri" id="bCam">📷 تصوير</button><button id="bGal">🖼 من المعرض</button></div><div class="photos">${ph}</div><input id="fCam" type="file" accept="image/*" capture="environment" hidden><input id="fGal" type="file" accept="image/*" multiple hidden>`, { v: R.photos.length }) +
    sec('التوقيع', `<canvas id="sig" class="sig" width="640" height="300"></canvas><div class="acts" style="margin:10px 0 0"><button class="ghost" id="sigClr">مسح التوقيع</button></div>`);
  initSig();
  window.scrollTo(0, y);
}
$('#form').addEventListener('input', e => {
  const p = e.target.dataset.p; if (!p) return;
  let v = e.target.value;
  setP(p, v);
  if (p === 'no') R.no = Number(v) || 0;
  if (p.startsWith('manpower.') && p.endsWith('.n')) { const t = $('#totMan'); if (t) t.textContent = 'الإجمالي ' + totalMan(); }
  scheduleSave();
});
$('#form').addEventListener('change', e => { if (e.target.dataset.p) { setP(e.target.dataset.p, e.target.value); scheduleSave(); } });
$('#form').addEventListener('click', e => {
  const del = e.target.closest('[data-del]'), add = e.target.closest('[data-add]');
  if (del) {
    const [k, i] = del.dataset.del.split(':'); R[k].splice(+i, 1);
    if (k === 'works' && !R.works.length) R.works.push({ d: '', l: '', q: '', u: '' });
    scheduleSave(); renderForm();
  } else if (add) {
    const k = add.dataset.add;
    R[k].push({ manpower: { t: '', n: '' }, equipment: { t: '', n: '', s: 'شغال' }, works: { d: '', l: '', q: '', u: '' }, materials: { d: '', q: '', n: '' } }[k]);
    scheduleSave(); renderForm();
  } else if (e.target.id === 'bCam') $('#fCam').click();
  else if (e.target.id === 'bGal') $('#fGal').click();
  else if (e.target.id === 'sigClr') { R.sig = ''; clearSig(); scheduleSave(); }
});
$('#form').addEventListener('change', async e => {
  if (e.target.id !== 'fCam' && e.target.id !== 'fGal') return;
  const files = [...e.target.files]; e.target.value = '';
  for (const f of files) {
    try { R.photos.push({ data: await shrink(f), cap: '' }); } catch (err) { toast('صورة فشلت'); }
  }
  scheduleSave(); renderForm();
});
async function shrink(file, max = 1280) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  const w = bmp.width, h = bmp.height, s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.78);
}

/* ---------- signature ---------- */
function clearSig() { const c = $('#sig'); if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height); }
function initSig() {
  const c = $('#sig'); if (!c) return;
  const g = c.getContext('2d'); g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  if (R.sig) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0); im.src = R.sig; }
  let draw = false;
  const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  c.onpointerdown = e => { draw = true; c.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y + 0.1); g.stroke(); };
  c.onpointermove = e => { if (!draw) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); };
  const end = () => { if (!draw) return; draw = false; R.sig = c.toDataURL('image/png'); scheduleSave(); };
  c.onpointerup = end; c.onpointercancel = end;
}

/* ---------- report layout (for PDF) ---------- */
const RPCSS = `
.rp{font-family:"Noto Naskh Arabic","Noto Sans Arabic",Tahoma,Arial,sans-serif;direction:rtl;text-align:right;color:#111;background:#fff;font-size:13px;line-height:1.55;padding:0 36px;width:794px;box-sizing:border-box}
.rp *{box-sizing:border-box}
.rp .ttl{background:#111;color:#fff;padding:10px 14px;display:table;width:100%;margin-bottom:10px}
.rp .ttl div{display:table-cell;vertical-align:middle}
.rp .ttl .a{font-size:21px;font-weight:700}
.rp .ttl .e{font-size:12px;direction:ltr;text-align:left;opacity:.85}
.rp table{width:100%;border-collapse:collapse}
.rp td,.rp th{border:1px solid #444;padding:4px 8px;vertical-align:top}
.rp th{background:#e6e6e6;font-weight:700;text-align:right}
.rp td.k{background:#f1f1f1;font-weight:700;width:17%}
.rp .sec{margin-top:12px}
.rp .sh{background:#e6e6e6;border:1px solid #444;border-bottom:0;font-weight:700;padding:4px 10px;display:table;width:100%}
.rp .sh span{display:table-cell}
.rp .sh .en{direction:ltr;text-align:left;font-weight:400;font-size:11px;color:#444}
.rp .tx{border:1px solid #444;padding:6px 10px;white-space:pre-wrap}
.rp .tx.u{border-top:0}
.rp .pg{display:table;width:100%;table-layout:fixed;border-collapse:collapse}
.rp .pg.u{margin-top:0}
.rp .pc{display:table-cell;width:50%;padding:5px;vertical-align:top;border:1px solid #444}
.rp .pc img{display:block;width:100%;height:230px;object-fit:cover}
.rp .pc div{margin-top:4px;min-height:20px;font-size:12px}
.rp .sg{display:table;width:100%}
.rp .sg>div{display:table-cell;width:50%;padding:6px 8px;border:1px solid #444;height:110px;vertical-align:top}
.rp .sg img{height:70px;display:block;margin-top:2px}
`;
function reportHTML(r) {
  const P = r.project;
  const rows = (arr, keys) => arr.filter(o => nonEmpty(o, keys));
  const man = rows(r.manpower, ['t', 'n']), eq = rows(r.equipment, ['t', 'n']), wk = rows(r.works, ['d', 'l', 'q']), mt = rows(r.materials, ['d', 'q', 'n']);
  const head = (a, e) => `<div class="sh"><span>${a}</span><span class="en">${e}</span></div>`;
  const U = i => i > 0 ? ' class="u"' : '';
  let h = `<div class="rp"><div class="ttl"><div class="a">تقرير الموقع اليومي</div><div class="e">Daily Site Report<br>No. ${pad3(r.no)}</div></div>`;
  h += `<table><tr><td class="k">المشروع</td><td colspan="3">${esc(P.name)}</td></tr>
    <tr><td class="k">الموقع</td><td>${esc(P.location)}</td><td class="k">رقم التقرير</td><td>${pad3(r.no)}</td></tr>
    <tr><td class="k">المالك</td><td>${esc(P.owner)}</td><td class="k">التاريخ</td><td>${esc(dayName(r.date))} ${esc(fmtDate(r.date))}</td></tr>
    <tr><td class="k">المقاول</td><td>${esc(P.contractor)}</td><td class="k">الطقس</td><td>${esc(r.weather)}${r.temp ? ' · ' + esc(r.temp) + '°م' : ''}</td></tr>
    <tr><td class="k">الاستشاري</td><td>${esc(P.consultant)}</td><td class="k">ساعات العمل</td><td>${esc(r.from)} - ${esc(r.to)}</td></tr></table>`;
  if (man.length) {
    const tot = man.reduce((s, x) => s + (parseFloat(x.n) || 0), 0);
    h += `<div class="sec">${head('العمالة', 'Manpower')}<table><tr><th>الحرفة</th><th style="width:90px">العدد</th></tr>` +
      man.map((x, i) => `<tr${i > 1 ? ' class="u"' : ''}><td>${esc(x.t)}</td><td>${esc(x.n)}</td></tr>`).join('') +
      `<tr class="u"><th>الإجمالي</th><th>${tot}</th></tr></table></div>`;
  }
  if (eq.length) h += `<div class="sec">${head('المعدات', 'Equipment')}<table><tr><th>المعدة</th><th style="width:90px">العدد</th><th style="width:110px">الحالة</th></tr>` +
    eq.map((x, i) => `<tr${i > 0 ? ' class="u"' : ''}><td>${esc(x.t)}</td><td>${esc(x.n)}</td><td>${esc(x.s)}</td></tr>`).join('') + '</table></div>';
  if (wk.length) h += `<div class="sec">${head('الأعمال المنفذة', 'Work Executed')}<table><tr><th>وصف العمل</th><th style="width:150px">الموقع</th><th style="width:120px">الكمية</th></tr>` +
    wk.map((x, i) => `<tr${i > 0 ? ' class="u"' : ''}><td>${esc(x.d)}</td><td>${esc(x.l)}</td><td>${esc(x.q)} ${esc(x.u)}</td></tr>`).join('') + '</table></div>';
  if (mt.length) h += `<div class="sec">${head('المواد الواردة والاختبارات', 'Materials &amp; Tests')}<table><tr><th>البند</th><th style="width:110px">الكمية</th><th style="width:210px">ملاحظات</th></tr>` +
    mt.map((x, i) => `<tr${i > 0 ? ' class="u"' : ''}><td>${esc(x.d)}</td><td>${esc(x.q)}</td><td>${esc(x.n)}</td></tr>`).join('') + '</table></div>';
  const para = (title, en, txt) => {
    const ps = String(txt || '').split(/\n+/).map(s => s.trim()).filter(Boolean);
    if (!ps.length) return '';
    return `<div class="sec">${head(title, en)}` + ps.map((p, i) => `<div class="tx${i > 0 ? ' u' : ''}">${esc(p)}</div>`).join('') + '</div>';
  };
  h += para('ملاحظات وتعليمات المهندس', 'Engineer Notes &amp; Instructions', r.notes);
  h += para('المعوقات والتأخيرات', 'Issues &amp; Delays', r.issues);
  h += para('السلامة والصحة المهنية', 'Health &amp; Safety', r.safety);
  if (r.photos.length) {
    h += `<div class="sec">${head('الصور', 'Photos')}`;
    for (let i = 0; i < r.photos.length; i += 2) {
      const cell = x => x ? `<div class="pc"><img src="${x.data}">${x.cap ? '<div>' + esc(x.cap) + '</div>' : '<div></div>'}</div>` : '<div class="pc"></div>';
      h += `<div class="pg${i > 0 ? ' u' : ''}">${cell(r.photos[i])}${cell(r.photos[i + 1])}</div>`;
    }
    h += '</div>';
  }
  h += `<div class="sec">${head('الاعتماد', 'Sign-off')}<div class="sg"><div>المهندس: ${esc(P.engineer)}<br>${P.consultant ? esc(P.consultant) : ''}${r.sig ? '<img src="' + r.sig + '">' : ''}</div><div>استلام المقاول: ${esc(P.contractor)}</div></div></div>`;
  return h + '</div>';
}

/* ---------- PDF ---------- */
const PW = 794, PH = 1123, TOP = 34, BOT = 46, AV = PH - TOP - BOT, SC = 2;
function loadImg(url) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('render')); i.src = url; }); }
async function makePages(r) {
  const html = reportHTML(r);
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;width:' + PW + 'px';
  const st = document.createElement('style'); st.textContent = RPCSS;
  host.appendChild(st); host.insertAdjacentHTML('beforeend', html); document.body.appendChild(host);
  const root = host.querySelector('.rp');
  await Promise.all([...host.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : 0));
  const base = root.getBoundingClientRect().top;
  const total = Math.ceil(root.getBoundingClientRect().height);
  const cands = [...root.querySelectorAll('.sec,.u')].map(el => Math.round(el.getBoundingClientRect().top - base)).sort((a, b) => a - b);
  const xhtml = new XMLSerializer().serializeToString(root);
  host.remove();
  const breaks = [0]; let start = 0;
  while (start + AV < total) {
    let best = null;
    for (const c of cands) if (c > start + 40 && c <= start + AV) best = c;
    if (best == null) best = start + AV;
    breaks.push(best); start = best;
  }
  const n = breaks.length, out = [];
  for (let i = 0; i < n; i++) {
    const y0 = breaks[i], h = (breaks[i + 1] || total) - y0;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}"><foreignObject x="0" y="0" width="${PW}" height="${PH}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${PW}px;height:${PH}px;background:#fff;position:relative;overflow:hidden"><style>${RPCSS}</style><div style="position:absolute;left:0;top:${TOP}px;width:${PW}px;height:${Math.min(h + 2, AV)}px;overflow:hidden"><div style="position:absolute;left:0;top:${-y0}px;width:${PW}px">${xhtml}</div></div></div></foreignObject></svg>`;
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const img = await loadImg(url);
    const c = document.createElement('canvas'); c.width = PW * SC; c.height = PH * SC;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    g.fillStyle = '#555'; g.font = (11 * SC) + 'px sans-serif'; g.textBaseline = 'alphabetic';
    g.direction = 'ltr'; g.textAlign = 'right';
    g.fillText('Page ' + (i + 1) + ' / ' + n, (PW - 36) * SC, (PH - 22) * SC);
    g.textAlign = 'left';
    g.fillText((r.project.name || '') + '  ·  ' + pad3(r.no) + '  ·  ' + fmtDate(r.date), 36 * SC, (PH - 22) * SC);
    g.strokeStyle = '#999'; g.lineWidth = SC; g.beginPath(); g.moveTo(36 * SC, (PH - 38) * SC); g.lineTo((PW - 36) * SC, (PH - 38) * SC); g.stroke();
    out.push(c);
  }
  return out;
}
function dataUrlBytes(u) { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
function buildPdf(canvases) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  push(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  const n = canvases.length;
  const obj = (id, fn) => { offs[id] = len; push(id + ' 0 obj\n'); fn(); push('\nendobj\n'); };
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push('<< /Type /Pages /Count ' + n + ' /Kids [' + canvases.map((_, i) => (3 + 3 * i) + ' 0 R').join(' ') + '] >>'));
  canvases.forEach((c, i) => {
    const jpg = dataUrlBytes(c.toDataURL('image/jpeg', 0.86));
    const pid = 3 + 3 * i;
    obj(pid, () => push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + (pid + 2) + ' 0 R >> >> /Contents ' + (pid + 1) + ' 0 R >>'));
    const cs = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    obj(pid + 1, () => push('<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream'));
    obj(pid + 2, () => { push('<< /Type /XObject /Subtype /Image /Width ' + c.width + ' /Height ' + c.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n'); push(jpg); push('\nendstream'); });
  });
  const xr = len, total = 3 + 3 * n;
  push('xref\n0 ' + total + '\n0000000000 65535 f \n');
  for (let i = 1; i < total; i++) push(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
  push('trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF');
  return new Blob(parts, { type: 'application/pdf' });
}

let pdfBlob = null, pdfName = 'report.pdf';
$('#btnPdf').onclick = async () => {
  await saveNow();
  show('vPrev'); history.pushState({ v: 'prev' }, '');
  $('#pv').innerHTML = '<div class="spin">جاري تجهيز التقرير...</div>';
  try {
    const cs = await makePages(R);
    pdfBlob = buildPdf(cs);
    pdfName = 'site-report-' + pad3(R.no) + '-' + R.date + '.pdf';
    $('#pv').innerHTML = cs.map(c => `<img src="${c.toDataURL('image/jpeg', 0.7)}" alt="">`).join('');
  } catch (e) {
    $('#pv').innerHTML = '<div class="spin">حصلت مشكلة في تجهيز التقرير: ' + esc(e.message) + '</div>';
    pdfBlob = null;
  }
};
$('#btnPvBack').onclick = () => history.back();
$('#btnDl').onclick = () => {
  if (!pdfBlob) return;
  const a = document.createElement('a'); a.href = URL.createObjectURL(pdfBlob); a.download = pdfName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  toast('جاري تحميل الملف');
};
$('#btnShare').onclick = async () => {
  if (!pdfBlob) return;
  const f = new File([pdfBlob], pdfName, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'تقرير الموقع اليومي ' + pad3(R.no) }); } catch (e) { if (e.name !== 'AbortError') toast('المشاركة فشلت'); }
  } else toast('المشاركة مش متاحة هنا، استخدم تحميل PDF');
};

/* ---------- boot ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__app = { get R() { return R; }, set R(v) { R = v; }, renderForm, makePages, buildPdf, newReport, show };
renderList();
