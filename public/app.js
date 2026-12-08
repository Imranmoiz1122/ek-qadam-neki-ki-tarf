// ایک قدم نیکی کی طرف — frontend (no build step, plain JS)
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const fmt = n => Number(n || 0).toLocaleString('en-US');
let ME = null;
let HOME = null;
let prayerTimer = null;

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'کچھ مسئلہ ہوا، دوبارہ کوشش کریں');
  return data;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });

// ---------- navigation ----------
function show(view) {
  $$('.view').forEach(v => v.hidden = true);
  $('#view-' + view).hidden = false;
  $$('#mainNav .nav-btn').forEach(b => b.classList.toggle('active', b.dataset.nav === view));
  window.scrollTo({ top: 0 });
  if (view === 'dashboard') loadDashboard();
  if (view === 'submit') prepSubmit();
  if (view === 'admin') loadAdmin();
  if (view === 'auth') prepAuth();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-nav]');
  if (!b) return;
  e.preventDefault();
  const v = b.dataset.nav;
  if ((v === 'submit' || v === 'dashboard') && !ME) { show('auth'); setMsg('#loginMsg', 'پہلے لاگ اِن کریں یا نیا کھاتہ بنائیں', 'err'); return; }
  if (v === 'admin' && (!ME || ME.role !== 'admin')) { show('home'); return; }
  show(v);
});
function setMsg(sel, text, cls) { const el = $(sel); if (el) { el.textContent = text; el.className = 'msg ' + (cls || ''); } }

// ---------- home ----------
function mediaCard(m) {
  return `<a class="media-card" href="${m.url}" target="_blank" rel="noopener">
    <div class="m-person">${m.person}</div><div class="m-title">${m.title}</div>
    <div class="m-watch">▶ یوٹیوب پر دیکھیں</div></a>`;
}
function hadithHTML(h) {
  if (!h) return 'ابھی کوئی حدیث شامل نہیں۔';
  return `<p class="arabic" dir="rtl">${h.arabic}</p>
    <p>${h.urdu}</p>
    <p class="ref">${h.book} — ${h.reference}</p>
    ${h.explanation ? `<p class="note">${h.explanation}</p>` : ''}`;
}
async function loadHome() {
  HOME = await api('/api/home');
  HOME.prayer._loadedAt = Date.now();
  ME = HOME.me;
  $('#authNavBtn').textContent = ME ? `لاگ آؤٹ (${ME.name})` : 'لاگ اِن';
  const p = HOME.prayer;
  $('#dateline').textContent = `${p.hijriStr} • ${p.gregStr} • میرپور، آزاد کشمیر`;
  $('#stripToday').textContent = fmt(HOME.stats.today);
  $('#statToday').textContent = fmt(HOME.stats.today);
  $('#statMonth').textContent = fmt(HOME.stats.month);
  $('#statTotal').textContent = fmt(HOME.stats.total);
  $('#statMembers').textContent = fmt(HOME.stats.members);
  renderPrayer(p);
  // special days
  const sw = $('#specialWrap');
  if (HOME.special.today.length) {
    sw.innerHTML = HOME.special.today.map(s => `
      <section class="special-banner"><h2>🌙 آج ${s.kind}: ${s.title}</h2>
      <div class="teach">${s.teaching || ''}</div></section>`).join('');
  } else if (HOME.special.upcoming) {
    sw.innerHTML = `<div class="upcoming-line">آنے والا خاص دن: ${HOME.special.upcoming.title} — ${HOME.special.upcoming.inDays} دن بعد</div>`;
  } else sw.innerHTML = '';
  // announcements
  $('#announceWrap').innerHTML = HOME.announcements.map(a =>
    `<div class="announce">📢 ${a.text}</div>`).join('');
  $('#homeHadithBody').innerHTML = hadithHTML(HOME.hadith);
  $('#hadithBody').innerHTML = hadithHTML(HOME.hadith);
  // leaderboard
  if (HOME.leaderboard) {
    $('#leaderWrap').hidden = false;
    $('#leaderList').innerHTML = HOME.leaderboard.map(l =>
      `<li>${l.name} — <span class="lcount">${fmt(l.total)}</span></li>`).join('') || '<li>ابھی کوئی انٹری نہیں</li>';
  } else $('#leaderWrap').hidden = true;
  $('#homeMedia').innerHTML = [...HOME.gallery.slice(0, 2), ...HOME.naats.slice(0, 2)].map(mediaCard).join('');
  $('#galleryGrid').innerHTML = HOME.gallery.map(mediaCard).join('');
  $('#naatGrid').innerHTML = HOME.naats.map(mediaCard).join('');
  $('#markazName').textContent = HOME.markaz.name;
  $('#markazIntro').textContent = HOME.markaz.intro;
  $('#markazTimings').textContent = HOME.markaz.timings;
  $('#markazHoliday').textContent = HOME.markaz.holiday;
  $('#adminSetupWrap').hidden = !HOME.needsAdminSetup;
  $('#adminBtn').hidden = !(ME && ME.role === 'admin');
}
function renderPrayer(p) {
  $('#prayerGrid').innerHTML = p.rows.map(r => `
    <div class="prayer-row" data-mins="${r.mins}" data-main="${r.main ? 1 : 0}" data-name="${r.name}">
      <span class="pname">${r.name}</span><span class="now-tag" hidden>موجودہ وقت</span>
      <span class="ptime">${r.time} <small>${r.ampm}</small></span>
    </div>`).join('');
  tickPrayer(p);
  if (prayerTimer) clearInterval(prayerTimer);
  prayerTimer = setInterval(() => tickPrayer(p), 1000);
}
function tickPrayer(p) {
  // recompute "now" in PKT from client clock converted via server offset captured at load
  const serverNow = p.nowMins + (Date.now() - (p._loadedAt || Date.now())) / 60000;
  const now = ((serverNow % 1440) + 1440) % 1440;
  const mains = p.rows.filter(r => r.main);
  let current = mains[mains.length - 1], next = null, nextMins = 0;
  for (const r of mains) { if (r.mins <= now) current = r; }
  for (const r of mains) { if (r.mins > now) { next = r; nextMins = r.mins; break; } }
  if (!next) { next = mains[0]; nextMins = mains[0].mins + 1440; }
  $$('#prayerGrid .prayer-row').forEach(el => {
    const isCur = +el.dataset.mins === current.mins && el.dataset.name === current.name;
    el.classList.toggle('current', isCur);
    const tag = el.querySelector('.now-tag'); if (tag) tag.hidden = !isCur;
  });
  const left = Math.max(0, Math.round((nextMins - now) * 60));
  const hh = Math.floor(left / 3600), mm = Math.floor((left % 3600) / 60), ss = left % 60;
  $('#countdown').textContent = `${next.name} کی نماز میں ${hh ? hh + ' گھنٹے ' : ''}${mm} منٹ ${ss} سیکنڈ باقی ہیں`;
}

// ---------- auth ----------
function prepAuth() {
  $('#loginCard').hidden = !!ME; $('#registerCard').hidden = true; $('#logoutCard').hidden = !ME;
  if (ME) { $('#logoutName').textContent = `السلام علیکم، ${ME.name}`; $('#adminBtn').hidden = ME.role !== 'admin'; }
}
$('#showRegister').addEventListener('click', e => { e.preventDefault(); $('#loginCard').hidden = true; $('#registerCard').hidden = false; });
$('#showLogin').addEventListener('click', e => { e.preventDefault(); $('#registerCard').hidden = true; $('#loginCard').hidden = false; });
$('#registerBtn').addEventListener('click', async () => {
  try {
    const r = await post('/api/register', { name: $('#regName').value, mobile: $('#regMobile').value, password: $('#regPass').value });
    setMsg('#regMsg', 'ماشاءاللہ! کھاتہ بن گیا ہے۔ اب آپ درودِ پاک درج کر سکتی ہیں۔', 'ok');
    await loadHome(); show('submit');
  } catch (err) { setMsg('#regMsg', err.message, 'err'); }
});
$('#loginBtn').addEventListener('click', async () => {
  try {
    await post('/api/login', { mobile: $('#loginMobile').value, password: $('#loginPass').value });
    await loadHome(); show('submit');
  } catch (err) { setMsg('#loginMsg', err.message, 'err'); }
});
$('#logoutBtn').addEventListener('click', async () => { await post('/api/logout'); ME = null; await loadHome(); show('home'); });
$('#asBtn').addEventListener('click', async () => {
  try {
    await post('/api/admin-setup', { name: $('#asName').value, mobile: $('#asMobile').value, password: $('#asPass').value });
    setMsg('#asMsg', 'منتظم کھاتہ بن گیا ہے۔', 'ok'); await loadHome(); show('admin');
  } catch (err) { setMsg('#asMsg', err.message, 'err'); }
});

// ---------- submit ----------
function prepSubmit() {
  if (!ME) return;
  $('#submitWho').textContent = `نام: ${ME.name}`;
  if (HOME) $('#submitDate').textContent = `تاریخ: ${HOME.prayer.gregStr} — ${HOME.prayer.hijriStr}`;
  $('#confirmBox').hidden = true; setMsg('#submitMsg', '');
}
let pendingCount = null;
$('#submitBtn').addEventListener('click', async () => {
  const count = parseInt($('#duroodCount').value, 10);
  if (!count || count < 1) { setMsg('#submitMsg', 'پہلے تعداد لکھیں', 'err'); return; }
  pendingCount = count;
  try {
    const r = await post('/api/submit', { count });
    if (r.needsConfirm) {
      $('#confirmText').textContent = `آج آپ پہلے ہی ${fmt(r.existingCount)} درودِ پاک درج کر چکی ہیں۔ کیا آپ اسے بدل کر ${fmt(count)} کرنا چاہتی ہیں؟ پرانی تعداد ختم ہو جائے گی، دگنی نہیں ہوگی۔`;
      $('#confirmBox').hidden = false; setMsg('#submitMsg', '');
      return;
    }
    afterSubmit(r);
  } catch (err) { setMsg('#submitMsg', err.message, 'err'); }
});
$('#confirmYes').addEventListener('click', async () => {
  try { const r = await post('/api/submit', { count: pendingCount, confirm: true }); $('#confirmBox').hidden = true; afterSubmit(r); }
  catch (err) { setMsg('#submitMsg', err.message, 'err'); }
});
$('#confirmNo').addEventListener('click', () => { $('#confirmBox').hidden = true; setMsg('#submitMsg', 'پرانی تعداد ہی رہنے دی گئی ہے۔', 'ok'); });
async function afterSubmit(r) {
  setMsg('#submitMsg', r.message, 'ok');
  $('#duroodCount').value = '';
  await loadHome();
}

// ---------- dashboard ----------
async function loadDashboard() {
  if (!ME) return;
  try {
    const d = await api('/api/my');
    $('#dashName').textContent = `میرا نام: ${d.name}`;
    $('#myToday').textContent = fmt(d.totals.today);
    $('#myWeek').textContent = fmt(d.totals.week);
    $('#myMonth').textContent = fmt(d.totals.month);
    $('#myTotal').textContent = fmt(d.totals.total);
    $('#comToday').textContent = fmt(d.stats.today);
    $('#comMonth').textContent = fmt(d.stats.month);
    $('#comTotal').textContent = fmt(d.stats.total);
    $('#myEntries').innerHTML = d.entries.map(e =>
      `<div class="row"><span>${e.date}</span><b>${fmt(e.count)}</b></div>`).join('') || '<p class="note">ابھی کوئی انٹری نہیں</p>';
    $('#myMonthly').innerHTML = d.monthly.map(m =>
      `<div class="row"><span>${m.ym}</span><b>${fmt(m.total)}</b></div>`).join('') || '<p class="note">ابھی کوئی ریکارڈ نہیں</p>';
  } catch (err) { /* session expired */ show('auth'); }
}

// ---------- admin ----------
let ADMIN = null;
async function loadAdmin() {
  try { ADMIN = await api('/api/admin/overview'); } catch (e) { show('home'); return; }
  const a = ADMIN;
  $('#adToday').textContent = fmt(a.stats.today); $('#adMonth').textContent = fmt(a.stats.month);
  $('#adTotal').textContent = fmt(a.stats.total); $('#adMembers').textContent = fmt(a.stats.members);
  $('#adMembersList').innerHTML = a.members.map(m => `
    <div class="row"><span>${m.name} — ${m.mobile} ${m.role === 'admin' ? '(منتظم)' : ''} ${m.active ? '' : '⛔ غیر فعال'}</span>
    <span class="acts">${m.role !== 'admin' ? `<button class="btn ${m.active ? 'btn-danger' : 'btn-green'}" onclick="toggleMember(${m.id},${m.active ? 0 : 1})">${m.active ? 'غیر فعال کریں' : 'فعال کریں'}</button>` : ''}</span></div>`).join('');
  $('#adSubsList').innerHTML = a.submissions.map(s => `
    <div class="row"><span>${s.name} — ${s.date} — <b>${fmt(s.count)}</b></span>
    <span class="acts"><button class="btn btn-soft" onclick="correctSub(${s.id},${s.count})">تصحیح</button>
    <button class="btn btn-danger" onclick="deleteSub(${s.id})">حذف</button></span></div>`).join('') || '<p class="note">کوئی انٹری نہیں</p>';
  $('#adCorrList').innerHTML = a.corrections.map(c =>
    `<div class="row"><span>${c.date || ''} — ${fmt(c.old_count)} ← ${fmt(c.new_count)} (${c.note || ''})</span></div>`).join('') || '<p class="note">کوئی تصحیح نہیں</p>';
  $('#adReports').innerHTML = a.reports.map(r =>
    `<div class="row"><span>${r.ym} — کُل: <b>${fmt(r.total)}</b></span></div>`).join('') || '<p class="note">ابھی کوئی رپورٹ نہیں</p>';
  $('#setLeaderboard').checked = a.settings.leaderboard_public === '1';
  const z = parseInt(a.settings.zuhr_start, 10) || 750;
  $('#setZuhr').value = `${String(Math.floor(z / 60)).padStart(2, '0')}:${String(z % 60).padStart(2, '0')}`;
  $('#setHijriAdj').value = a.settings.hijri_adjust || '0';
  $('#setMarkazName').value = a.settings.markaz_name || '';
  $('#setMarkazIntro').value = a.settings.markaz_intro || '';
  $('#setMarkazTimings').value = a.settings.markaz_timings || '';
  $('#setMarkazHoliday').value = a.settings.markaz_holiday || '';
  $('#adAnnList').innerHTML = a.announcements.map(x =>
    `<div class="row"><span>${x.text}</span><span class="acts"><button class="btn btn-danger" onclick="delItem('announcements',${x.id})">حذف</button></span></div>`).join('');
  $('#adHadithList').innerHTML = a.hadiths.map(h =>
    `<div class="row"><span>${h.book} ${h.reference} — ${h.urdu.slice(0, 40)}…</span><span class="acts"><button class="btn btn-danger" onclick="delItem('hadiths',${h.id})">حذف</button></span></div>`).join('');
  $('#adSpecialList').innerHTML = a.specialDays.map(s =>
    `<div class="row"><span>${s.title} (${s.hijri_month}/${s.day_from}${s.day_to !== s.day_from ? '–' + s.day_to : ''})</span><span class="acts"><button class="btn btn-danger" onclick="delItem('special_days',${s.id})">حذف</button></span></div>`).join('');
  $('#adMediaList').innerHTML = a.media.map(m =>
    `<div class="row"><span>${m.kind === 'naat' ? 'نعت' : 'بیان'}: ${m.person}</span><span class="acts"><button class="btn btn-danger" onclick="delItem('media',${m.id})">حذف</button></span></div>`).join('');
}
window.toggleMember = async (id, active) => { await post(`/api/admin/members/${id}/active`, { active: !!active }); loadAdmin(); };
window.correctSub = async (id, oldCount) => {
  const v = prompt(`نئی درست تعداد لکھیں (پرانی: ${oldCount})`);
  if (v === null) return;
  try { await post(`/api/admin/submissions/${id}/correct`, { count: parseInt(v, 10) }); loadAdmin(); loadHome(); }
  catch (e) { alert(e.message); }
};
window.deleteSub = async id => { if (confirm('کیا آپ واقعی یہ انٹری حذف کرنا چاہتی ہیں؟')) { await api(`/api/admin/submissions/${id}`, { method: 'DELETE' }); loadAdmin(); loadHome(); } };
window.delItem = async (table, id) => { if (confirm('حذف کریں؟')) { await api(`/api/admin/${table}/${id}`, { method: 'DELETE' }); loadAdmin(); loadHome(); } };
$('#genReportBtn').addEventListener('click', async () => { await post('/api/admin/reports/generate', {}); loadAdmin(); });
$('#saveSettingsBtn').addEventListener('click', async () => {
  const [hh, mm] = ($('#setZuhr').value || '12:30').split(':').map(Number);
  await post('/api/admin/settings', {
    leaderboard_public: $('#setLeaderboard').checked ? '1' : '0',
    zuhr_start: String((hh * 60) + (mm || 0)),
    hijri_adjust: $('#setHijriAdj').value,
    markaz_name: $('#setMarkazName').value, markaz_intro: $('#setMarkazIntro').value,
    markaz_timings: $('#setMarkazTimings').value, markaz_holiday: $('#setMarkazHoliday').value
  });
  setMsg('#settingsMsg', 'ترتیبات محفوظ ہو گئیں', 'ok'); loadHome();
});
$('#annAddBtn').addEventListener('click', async () => {
  if (!$('#annText').value.trim()) return;
  await post('/api/admin/announcements', { text: $('#annText').value.trim(), active: 1 });
  $('#annText').value = ''; loadAdmin(); loadHome();
});
$('#hAddBtn').addEventListener('click', async () => {
  await post('/api/admin/hadiths', { arabic: $('#hArabic').value, urdu: $('#hUrdu').value, book: $('#hBook').value, reference: $('#hRef').value, explanation: $('#hExp').value });
  loadAdmin(); loadHome();
});
$('#sAddBtn').addEventListener('click', async () => {
  await post('/api/admin/special_days', {
    title: $('#sTitle').value, person: $('#sPerson').value, hijri_month: parseInt($('#sMonth').value, 10),
    day_from: parseInt($('#sFrom').value, 10), day_to: parseInt($('#sTo').value, 10),
    kind: $('#sKind').value, teaching: $('#sTeaching').value
  });
  loadAdmin(); loadHome();
});
$('#mAddBtn').addEventListener('click', async () => {
  await post('/api/admin/media', { kind: $('#mKind').value, title: $('#mTitle').value, person: $('#mPerson').value, topic: $('#mTopic').value, url: $('#mUrl').value, sort: 99 });
  loadAdmin(); loadHome();
});

// ---------- boot ----------
(async function init() {
  try { await loadHome(); } catch (e) { /* offline */ }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
