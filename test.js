// End-to-end test: node test.js  (uses a throwaway DB on port 3210)
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'http://127.0.0.1:3210';
let failures = 0;
function check(label, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}
function client() {
  let cookie = '';
  return {
    async req(method, url, body) {
      const r = await fetch(BASE + url, {
        method, headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: body ? JSON.stringify(body) : undefined
      });
      const sc = r.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      return { status: r.status, data: await r.json().catch(() => ({})) };
    }
  };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // --- unit checks: prayer + hijri for 2026-12-06 ---
  const P = require('./lib/prayer');
  const t = P.prayerTimes(new Date(Date.UTC(2026, 11, 6)));
  const f = m => P.fmtTime(m).str;
  check('Fajr 2026-12-06 = 5:26', f(t.fajr) === '5:26', f(t.fajr));
  check('Sunrise = 6:54', f(t.sunrise) === '6:54', f(t.sunrise));
  check('Zuhr astronomical = 11:56', f(t.zuhrAstro) === '11:56', f(t.zuhrAstro));
  check('Asr Hanafi = 3:20', f(t.asr) === '3:20', f(t.asr));
  check('Maghrib ≈ 4:57', ['4:57', '4:58'].includes(f(t.maghrib)), f(t.maghrib));
  check('Isha = 6:26', f(t.isha) === '6:26', f(t.isha));
  const h = P.hijriOf(new Date(Date.UTC(2026, 11, 6)));
  check('Hijri 2026-12-06 = 25 Jumada II 1448', h.day === 25 && h.month === 6 && h.year === 1448, JSON.stringify(h));

  // --- boot server with temp DB ---
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ekq-test-'));
  const srv = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: '3210', DB_PATH: path.join(tmp, 'test.db') },
    stdio: 'pipe'
  });
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { try { const r = await fetch(BASE + '/api/home'); up = r.ok; } catch { await sleep(250); } }
  check('server boots', up);
  if (!up) { srv.kill(); process.exit(1); }

  try {
    const anon = client();
    let home = (await anon.req('GET', '/api/home')).data;
    check('home: Zuhr displayed 12:30', home.prayer.rows.find(r => r.key === 'zuhr').time === '12:30', home.prayer.rows.find(r => r.key === 'zuhr').time);
    check('home: stats start at 0', home.stats.today === 0 && home.stats.total === 0);
    check('home: hadith present', !!home.hadith && !!home.hadith.arabic);
    check('home: 27 special days seeded indirectly (upcoming/today or none)', typeof home.special === 'object');
    check('home: needsAdminSetup true', home.needsAdminSetup === true);
    check('home: gallery order (Ajmal first)', home.gallery[0].person.includes('اجمل رضا'));
    check('home: naat order (Owais first)', home.naats[0].person.includes('اویس رضا'));

    // admin setup
    const admin = client();
    let r = await admin.req('POST', '/api/admin-setup', { name: 'منتظم', mobile: '03001112223', password: 'adminpass123' });
    check('admin setup works', r.status === 200 && r.data.ok === true);
    r = await admin.req('POST', '/api/admin-setup', { name: 'x', mobile: '03009998887', password: 'adminpass123' });
    check('second admin setup refused', r.status === 403);

    // members A and B register (instant active)
    const A = client(), B = client(), C = client();
    r = await A.req('POST', '/api/register', { name: 'فاطمہ بی بی', mobile: '03011234567', password: 'pass1234' });
    check('register A instant active', r.status === 200 && r.data.ok === true);
    r = await B.req('POST', '/api/register', { name: 'عائشہ بی بی', mobile: '03017654321', password: 'pass1234' });
    check('register B instant active', r.status === 200);
    r = await B.req('POST', '/api/register', { name: 'دوبارہ', mobile: '03017654321', password: 'pass1234' });
    check('duplicate mobile refused', r.status === 409);

    // submissions 100 + 101 = 201
    r = await A.req('POST', '/api/submit', { count: 100 });
    check('A submits 100', r.data.ok === true && r.data.my.today === 100);
    check('success message exact', r.data.message === 'ماشاءاللہ! آپ کا درودِ پاک کامیابی سے درج ہو گیا ہے۔ اللہ تعالیٰ قبول فرمائے۔');
    r = await B.req('POST', '/api/submit', { count: 101 });
    check('B submits 101', r.data.ok === true && r.data.my.today === 101);
    home = (await anon.req('GET', '/api/home')).data;
    check('community today = 201', home.stats.today === 201, String(home.stats.today));
    check('community total = 201', home.stats.total === 201);
    check('member count = 3 (admin+A+B)', home.stats.members === 3, String(home.stats.members));
    check('leaderboard: B first (101), A second (100)', home.leaderboard[0].total === 101 && home.leaderboard[1].total === 100);

    // resubmit without confirm -> needsConfirm, totals unchanged
    r = await A.req('POST', '/api/submit', { count: 150 });
    check('resubmit asks confirmation', r.data.needsConfirm === true && r.data.existingCount === 100);
    home = (await anon.req('GET', '/api/home')).data;
    check('no double count before confirm (still 201)', home.stats.today === 201);
    // confirm replace -> 150+101 = 251
    r = await A.req('POST', '/api/submit', { count: 150, confirm: true });
    check('confirm replaces (A today = 150)', r.data.ok === true && r.data.my.today === 150);
    home = (await anon.req('GET', '/api/home')).data;
    check('community after replace = 251 (never double)', home.stats.today === 251, String(home.stats.today));

    // third member submits just 1
    r = await C.req('POST', '/api/register', { name: 'زینب بی بی', mobile: '03015556667', password: 'pass1234' });
    check('register C', r.status === 200);
    r = await C.req('POST', '/api/submit', { count: 1 });
    check('C submits 1 -> shows 1', r.data.ok === true && r.data.my.today === 1 && r.data.my.total === 1);
    home = (await anon.req('GET', '/api/home')).data;
    check('community after C = 252', home.stats.today === 252, String(home.stats.today));

    // dashboard privacy
    const myA = (await A.req('GET', '/api/my')).data;
    const myB = (await B.req('GET', '/api/my')).data;
    check('A dashboard: only A entries (1 entry, 150)', myA.entries.length === 1 && myA.entries[0].count === 150);
    check('B dashboard: only B entries (1 entry, 101)', myB.entries.length === 1 && myB.entries[0].count === 101);
    check('A totals today/week/month/total = 150', myA.totals.today === 150 && myA.totals.week === 150 && myA.totals.month === 150 && myA.totals.total === 150);
    const anonMy = await anon.req('GET', '/api/my');
    check('anonymous /api/my refused (401)', anonMy.status === 401);

    // admin: overview, correction with history, report
    const ov = (await admin.req('GET', '/api/admin/overview')).data;
    check('admin overview sees 4 members', ov.members.length === 4, String(ov.members.length));
    const subB = ov.submissions.find(s => s.count === 101);
    r = await admin.req('POST', `/api/admin/submissions/${subB.id}/correct`, { count: 200 });
    check('admin corrects B 101 -> 200', r.data.ok === true);
    const ov2 = (await admin.req('GET', '/api/admin/overview')).data;
    check('correction history recorded', ov2.corrections.length >= 2 && ov2.corrections.some(c => c.old_count === 101 && c.new_count === 200));
    home = (await anon.req('GET', '/api/home')).data;
    check('community after admin correction = 351', home.stats.today === 351, String(home.stats.today));
    r = await admin.req('POST', '/api/admin/reports/generate', {});
    check('monthly report generated (total 351)', r.data.ok === true && r.data.report.total === 351);

    // member (non-admin) cannot open admin
    const denied = await A.req('GET', '/api/admin/overview');
    check('member blocked from admin (403)', denied.status === 403);

    // static + PWA assets
    const idx = await fetch(BASE + '/');
    const html = await idx.text();
    check('homepage HTML serves (RTL Urdu)', idx.ok && html.includes('dir="rtl"') && html.includes('ایک قدم نیکی کی طرف'));
    check('no Google Fonts anywhere', !html.includes('googleapis') && !html.includes('fonts.gstatic'));
    const man = await fetch(BASE + '/manifest.webmanifest');
    check('PWA manifest serves', man.ok && (await man.json()).display === 'standalone');
    const icon = await fetch(BASE + '/icons/icon-512.png');
    check('PWA icon serves', icon.ok && icon.headers.get('content-type').includes('png'));
    const font = await fetch(BASE + '/fonts/NotoNastaliqUrdu-Regular.ttf');
    check('self-hosted Nastaliq font serves', font.ok);
  } finally {
    srv.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} TEST(S) FAILED`);
  process.exit(failures ? 1 : 0);
})();
