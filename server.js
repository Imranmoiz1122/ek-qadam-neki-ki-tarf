// ایک قدم نیکی کی طرف — Durood Shareef community platform (standalone deployable copy)
// Single-file Express server + SQLite (node:sqlite, no native deps) + static frontend.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const P = require('./lib/prayer');
const SEED = require('./lib/seed');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'ek-qadam.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

// ---------- schema ----------
db.exec(`
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, member_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL, date TEXT NOT NULL, count INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT,
  UNIQUE(member_id, date)
);
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER, member_id INTEGER, date TEXT,
  old_count INTEGER, new_count INTEGER, note TEXT, by_admin INTEGER,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS hadiths (
  id INTEGER PRIMARY KEY AUTOINCREMENT, arabic TEXT, urdu TEXT, book TEXT, reference TEXT, explanation TEXT
);
CREATE TABLE IF NOT EXISTS special_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, person TEXT,
  hijri_month INTEGER, day_from INTEGER, day_to INTEGER, kind TEXT, teaching TEXT
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, title TEXT, person TEXT, topic TEXT, url TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT, at TEXT NOT NULL DEFAULT (datetime('now')), active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS monthly_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ym TEXT UNIQUE, total INTEGER, per_member TEXT, generated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings ( key TEXT PRIMARY KEY, value TEXT );
`);

// ---------- seed (only when tables are empty) ----------
function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) c FROM hadiths').get().c === 0) {
    const st = db.prepare('INSERT INTO hadiths (arabic,urdu,book,reference,explanation) VALUES (?,?,?,?,?)');
    for (const h of SEED.HADITHS) st.run(h.arabic, h.urdu, h.book, h.reference, h.explanation);
  }
  if (db.prepare('SELECT COUNT(*) c FROM special_days').get().c === 0) {
    const st = db.prepare('INSERT INTO special_days (title,person,hijri_month,day_from,day_to,kind,teaching) VALUES (?,?,?,?,?,?,?)');
    for (const s of SEED.SPECIAL_DAYS) st.run(s.title, s.person, s.hijri_month, s.day_from, s.day_to, s.kind, s.teaching);
  }
  if (db.prepare('SELECT COUNT(*) c FROM media').get().c === 0) {
    const st = db.prepare('INSERT INTO media (kind,title,person,topic,url,sort) VALUES (?,?,?,?,?,?)');
    SEED.MEDIA.forEach((m, i) => st.run(m.kind, m.title, m.person, m.topic, m.url, i));
  }
  const st = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
  for (const [k, v] of Object.entries(SEED.DEFAULT_SETTINGS)) st.run(k, v);
}
seedIfEmpty();

// ---------- settings helpers ----------
const getSetting = (k, dflt) => {
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k);
  return r ? r.value : dflt;
};
const setSetting = (k, v) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));

// ---------- admin bootstrap via env ----------
(function bootstrapAdmin() {
  const mobile = process.env.ADMIN_MOBILE, pass = process.env.ADMIN_PASSWORD;
  if (!mobile || !pass) return;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pass, salt, 64).toString('hex');
  const ex = db.prepare('SELECT id FROM members WHERE mobile=?').get(mobile);
  if (ex) db.prepare("UPDATE members SET pass_hash=?, salt=?, role='admin', active=1 WHERE id=?").run(hash, salt, ex.id);
  else db.prepare("INSERT INTO members (name,mobile,pass_hash,salt,role) VALUES (?,?,?,?, 'admin')").run('منتظم', mobile, hash, salt);
})();

// ---------- time helpers (Asia/Karachi = UTC+5, no DST) ----------
function pktNow() { return new Date(Date.now() + 5 * 3600 * 1000); } // read with getUTC*
function pktDateStr(d = pktNow()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
function pktMonthStr(d = pktNow()) { return pktDateStr(d).slice(0, 7); }
function weekStartStr() {
  const d = pktNow(); const dow = d.getUTCDay(); // 0 Sun
  const diff = (dow + 6) % 7; // week starts Monday
  const s = new Date(d.getTime() - diff * 86400000);
  return pktDateStr(s);
}

// ---------- auth helpers ----------
function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 64).toString('hex'); }
function makeSession(memberId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, member_id) VALUES (?,?)').run(token, memberId);
  return token;
}
function memberFromReq(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/ekq_session=([a-f0-9]{64})/);
  if (!m) return null;
  const row = db.prepare('SELECT mem.* FROM sessions s JOIN members mem ON mem.id=s.member_id WHERE s.token=?').get(m[1]);
  return row || null;
}
function requireLogin(req, res, next) {
  const mem = memberFromReq(req);
  if (!mem) return res.status(401).json({ error: 'پہلے لاگ اِن کریں' });
  if (!mem.active) return res.status(403).json({ error: 'یہ کھاتہ غیر فعال ہے، منتظم سے رابطہ کریں' });
  req.member = mem; next();
}
function requireAdmin(req, res, next) {
  requireLogin(req, res, () => {
    if (req.member.role !== 'admin') return res.status(403).json({ error: 'یہ صفحہ صرف منتظم کے لیے ہے' });
    next();
  });
}
const sessionCookie = token => `ekq_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`;

// ---------- aggregation helpers ----------
const sumWhere = (where, params) => db.prepare(`SELECT COALESCE(SUM(count),0) t FROM submissions ${where}`).get(...params).t;
function communityStats() {
  const today = pktDateStr(), month = pktMonthStr();
  return {
    today: sumWhere('WHERE date=?', [today]),
    month: sumWhere("WHERE substr(date,1,7)=?", [month]),
    total: sumWhere('', []),
    members: db.prepare('SELECT COUNT(*) c FROM members WHERE active=1').get().c
  };
}
function memberTotals(memberId) {
  const today = pktDateStr(), month = pktMonthStr(), wk = weekStartStr();
  return {
    today: sumWhere('WHERE member_id=? AND date=?', [memberId, today]),
    week: sumWhere('WHERE member_id=? AND date>=?', [memberId, wk]),
    month: sumWhere("WHERE member_id=? AND substr(date,1,7)=?", [memberId, month]),
    total: sumWhere('WHERE member_id=?', [memberId])
  };
}
function leaderboard(ym = pktMonthStr()) {
  return db.prepare(`
    SELECT mem.name AS name, SUM(s.count) AS total FROM submissions s
    JOIN members mem ON mem.id=s.member_id
    WHERE substr(s.date,1,7)=? GROUP BY s.member_id ORDER BY total DESC LIMIT 10`).all(ym);
}
function generateMonthlyReport(ym) {
  const total = sumWhere("WHERE substr(date,1,7)=?", [ym]);
  const per = db.prepare(`
    SELECT mem.name AS name, SUM(s.count) AS total FROM submissions s JOIN members mem ON mem.id=s.member_id
    WHERE substr(s.date,1,7)=? GROUP BY s.member_id ORDER BY total DESC`).all(ym);
  db.prepare('INSERT INTO monthly_reports (ym,total,per_member) VALUES (?,?,?) ON CONFLICT(ym) DO UPDATE SET total=excluded.total, per_member=excluded.per_member, generated_at=datetime(\'now\')')
    .run(ym, total, JSON.stringify(per));
  return { ym, total, per_member: per };
}
function autoReportPastMonth() {
  const now = pktNow();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const ym = pktMonthStr(prev);
  const has = db.prepare("SELECT COUNT(*) c FROM submissions WHERE substr(date,1,7)=?").get(ym).c;
  const done = db.prepare('SELECT COUNT(*) c FROM monthly_reports WHERE ym=?').get(ym).c;
  if (has > 0 && done === 0) generateMonthlyReport(ym);
}

// ---------- prayer payload ----------
function prayerPayload() {
  const now = pktNow();
  const dateUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const t = P.prayerTimes(dateUTC);
  const zuhrStart = Math.min(900, Math.max(660, parseInt(getSetting('zuhr_start', '750'), 10) || 750));
  const rows = [
    { key: 'fajr', name: 'فجر', mins: t.fajr, main: true },
    { key: 'sunrise', name: 'طلوعِ آفتاب', mins: t.sunrise, main: false },
    { key: 'ishraq', name: 'اشراق', mins: t.ishraq, main: false },
    { key: 'chasht', name: 'چاشت', mins: t.chasht, main: false },
    { key: 'zuhr', name: 'ظہر', mins: zuhrStart, main: true },
    { key: 'asr', name: 'عصر', mins: t.asr, main: true },
    { key: 'maghrib', name: 'مغرب', mins: t.maghrib, main: true },
    { key: 'awwabeen', name: 'اوابین', mins: t.awwabeen, main: false },
    { key: 'isha', name: 'عشاء', mins: t.isha, main: true },
    { key: 'tahajjud', name: 'تہجد', mins: t.tahajjud, main: false }
  ].map(r => ({ ...r, time: P.fmtTime(r.mins).str, ampm: P.fmtTime(r.mins).ampm }));
  const adj = parseInt(getSetting('hijri_adjust', '0'), 10) || 0;
  const hijri = P.hijriOf(dateUTC, adj);
  return {
    rows, zuhrAstro: P.fmtTime(t.zuhrAstro).str,
    hijri, hijriStr: `${hijri.day} ${P.HIJRI_MONTHS[hijri.month - 1]} ${hijri.year}ھ`,
    gregStr: `${P.URDU_WEEKDAYS[now.getUTCDay()]}، ${now.getUTCDate()} ${P.URDU_MONTHS_GREG[now.getUTCMonth()]} ${now.getUTCFullYear()}`,
    nowMins: now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60
  };
}
function specialDaysToday() {
  const now = pktNow();
  const dateUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const adj = parseInt(getSetting('hijri_adjust', '0'), 10) || 0;
  const h = P.hijriOf(dateUTC, adj);
  const today = db.prepare('SELECT * FROM special_days WHERE hijri_month=? AND day_from<=? AND day_to>=?').all(h.month, h.day, h.day);
  // next upcoming within 40 days
  let upcoming = null;
  for (let i = 1; i <= 40 && !upcoming; i++) {
    const d2 = new Date(dateUTC.getTime() + i * 86400000);
    const h2 = P.hijriOf(d2, adj);
    const hit = db.prepare('SELECT * FROM special_days WHERE hijri_month=? AND day_from=?').all(h2.month, h2.day);
    if (hit.length) upcoming = { ...hit[0], inDays: i };
  }
  return { today, upcoming };
}
function hadithOfDay() {
  const all = db.prepare('SELECT * FROM hadiths ORDER BY id').all();
  if (!all.length) return null;
  const now = pktNow();
  const dayIndex = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86400000);
  return all[dayIndex % all.length];
}

// ---------- app ----------
const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/api/home', (req, res) => {
  autoReportPastMonth();
  const mem = memberFromReq(req);
  const lbPublic = getSetting('leaderboard_public', '1') === '1';
  res.json({
    siteName: 'ایک قدم نیکی کی طرف',
    prayer: prayerPayload(),
    stats: communityStats(),
    special: specialDaysToday(),
    announcements: db.prepare('SELECT * FROM announcements WHERE active=1 ORDER BY id DESC LIMIT 5').all(),
    hadith: hadithOfDay(),
    leaderboard: (lbPublic || (mem && mem.role === 'admin')) ? leaderboard() : null,
    leaderboardPublic: lbPublic,
    gallery: db.prepare("SELECT * FROM media WHERE kind='bayan' ORDER BY sort").all(),
    naats: db.prepare("SELECT * FROM media WHERE kind='naat' ORDER BY sort").all(),
    markaz: {
      name: getSetting('markaz_name', ''), intro: getSetting('markaz_intro', ''),
      timings: getSetting('markaz_timings', ''), holiday: getSetting('markaz_holiday', '')
    },
    me: mem ? { id: mem.id, name: mem.name, role: mem.role } : null,
    needsAdminSetup: db.prepare("SELECT COUNT(*) c FROM members WHERE role='admin'").get().c === 0
  });
});

// ---------- auth ----------
app.post('/api/register', (req, res) => {
  const { name, mobile, password } = req.body || {};
  if (!name || !mobile || !password) return res.status(400).json({ error: 'نام، موبائل نمبر اور پاس ورڈ لازمی ہیں' });
  if (!/^0?3\d{9}$/.test(String(mobile).replace(/[\s-]/g, ''))) return res.status(400).json({ error: 'درست موبائل نمبر لکھیں (03 سے شروع، 11 ہندسے)' });
  if (String(password).length < 6) return res.status(400).json({ error: 'پاس ورڈ کم از کم 6 حروف کا ہو' });
  const mob = String(mobile).replace(/[\s-]/g, '');
  if (db.prepare('SELECT id FROM members WHERE mobile=?').get(mob)) return res.status(409).json({ error: 'اس موبائل نمبر سے کھاتہ پہلے سے موجود ہے — لاگ اِن کریں' });
  const salt = crypto.randomBytes(16).toString('hex');
  const r = db.prepare('INSERT INTO members (name,mobile,pass_hash,salt) VALUES (?,?,?,?)')
    .run(String(name).trim(), mob, hashPass(String(password), salt), salt);
  const token = makeSession(r.lastInsertRowid);
  res.setHeader('Set-Cookie', sessionCookie(token));
  res.json({ ok: true, name: String(name).trim() }); // instant active — no approval step
});
app.post('/api/login', (req, res) => {
  const { mobile, password } = req.body || {};
  const mob = String(mobile || '').replace(/[\s-]/g, '');
  const mem = db.prepare('SELECT * FROM members WHERE mobile=?').get(mob);
  if (!mem || mem.pass_hash !== hashPass(String(password || ''), mem.salt))
    return res.status(401).json({ error: 'موبائل نمبر یا پاس ورڈ درست نہیں' });
  if (!mem.active) return res.status(403).json({ error: 'یہ کھاتہ غیر فعال ہے، منتظم سے رابطہ کریں' });
  res.setHeader('Set-Cookie', sessionCookie(makeSession(mem.id)));
  res.json({ ok: true, name: mem.name, role: mem.role });
});
app.post('/api/logout', (req, res) => {
  const m = (req.headers.cookie || '').match(/ekq_session=([a-f0-9]{64})/);
  if (m) db.prepare('DELETE FROM sessions WHERE token=?').run(m[1]);
  res.setHeader('Set-Cookie', 'ekq_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/me', requireLogin, (req, res) => res.json({ id: req.member.id, name: req.member.name, role: req.member.role }));

// first-run admin setup (works only while no admin exists)
app.post('/api/admin-setup', (req, res) => {
  if (db.prepare("SELECT COUNT(*) c FROM members WHERE role='admin'").get().c > 0)
    return res.status(403).json({ error: 'منتظم پہلے سے موجود ہے' });
  const { name, mobile, password } = req.body || {};
  if (!name || !mobile || !password || String(password).length < 8)
    return res.status(400).json({ error: 'نام، موبائل اور کم از کم 8 حروف کا پاس ورڈ لازمی ہے' });
  const mob = String(mobile).replace(/[\s-]/g, '');
  const salt = crypto.randomBytes(16).toString('hex');
  const ex = db.prepare('SELECT id FROM members WHERE mobile=?').get(mob);
  let id;
  if (ex) { db.prepare("UPDATE members SET role='admin', pass_hash=?, salt=? WHERE id=?").run(hashPass(String(password), salt), salt, ex.id); id = ex.id; }
  else { id = db.prepare("INSERT INTO members (name,mobile,pass_hash,salt,role) VALUES (?,?,?,?,'admin')").run(String(name).trim(), mob, hashPass(String(password), salt), salt).lastInsertRowid; }
  res.setHeader('Set-Cookie', sessionCookie(makeSession(id)));
  res.json({ ok: true });
});

// ---------- durood submission ----------
app.post('/api/submit', requireLogin, (req, res) => {
  const count = parseInt((req.body || {}).count, 10);
  const confirm = !!(req.body || {}).confirm;
  if (!Number.isInteger(count) || count < 1 || count > 1000000)
    return res.status(400).json({ error: 'درست تعداد لکھیں (1 یا اس سے زیادہ)' });
  const today = pktDateStr();
  const existing = db.prepare('SELECT * FROM submissions WHERE member_id=? AND date=?').get(req.member.id, today);
  if (existing && !confirm)
    return res.json({ needsConfirm: true, existingCount: existing.count });
  if (existing) {
    db.prepare('UPDATE submissions SET count=?, updated_at=datetime(\'now\') WHERE id=?').run(count, existing.id);
    db.prepare('INSERT INTO corrections (submission_id,member_id,date,old_count,new_count,note,by_admin) VALUES (?,?,?,?,?,?,?)')
      .run(existing.id, req.member.id, today, existing.count, count, 'ممبر نے خود تصحیح کی', req.member.id);
  } else {
    db.prepare('INSERT INTO submissions (member_id,date,count) VALUES (?,?,?)').run(req.member.id, today, count);
  }
  res.json({ ok: true, message: 'ماشاءاللہ! آپ کا درودِ پاک کامیابی سے درج ہو گیا ہے۔ اللہ تعالیٰ قبول فرمائے۔', my: memberTotals(req.member.id), stats: communityStats() });
});

// ---------- personal dashboard ----------
app.get('/api/my', requireLogin, (req, res) => {
  const id = req.member.id;
  const entries = db.prepare('SELECT date, count FROM submissions WHERE member_id=? ORDER BY date DESC LIMIT 60').all(id);
  const monthly = db.prepare("SELECT substr(date,1,7) ym, SUM(count) total FROM submissions WHERE member_id=? GROUP BY ym ORDER BY ym DESC LIMIT 12").all(id);
  res.json({ name: req.member.name, totals: memberTotals(id), entries, monthly, stats: communityStats() });
});

// ---------- admin ----------
app.get('/api/admin/overview', requireAdmin, (req, res) => {
  res.json({
    stats: communityStats(),
    members: db.prepare('SELECT id,name,mobile,role,active,created_at FROM members ORDER BY id').all(),
    submissions: db.prepare(`
      SELECT s.id, s.date, s.count, mem.name, mem.id AS member_id FROM submissions s
      JOIN members mem ON mem.id=s.member_id ORDER BY s.date DESC, s.id DESC LIMIT 100`).all(),
    corrections: db.prepare('SELECT * FROM corrections ORDER BY id DESC LIMIT 50').all(),
    reports: db.prepare('SELECT id,ym,total,generated_at FROM monthly_reports ORDER BY ym DESC').all(),
    settings: {
      leaderboard_public: getSetting('leaderboard_public', '1'),
      zuhr_start: getSetting('zuhr_start', '750'),
      hijri_adjust: getSetting('hijri_adjust', '0'),
      markaz_name: getSetting('markaz_name', ''), markaz_intro: getSetting('markaz_intro', ''),
      markaz_timings: getSetting('markaz_timings', ''), markaz_holiday: getSetting('markaz_holiday', '')
    },
    hadiths: db.prepare('SELECT * FROM hadiths ORDER BY id').all(),
    specialDays: db.prepare('SELECT * FROM special_days ORDER BY hijri_month, day_from').all(),
    media: db.prepare('SELECT * FROM media ORDER BY kind, sort').all(),
    announcements: db.prepare('SELECT * FROM announcements ORDER BY id DESC').all()
  });
});
app.post('/api/admin/members/:id/active', requireAdmin, (req, res) => {
  db.prepare('UPDATE members SET active=? WHERE id=?').run(req.body.active ? 1 : 0, req.params.id);
  res.json({ ok: true });
});
app.post('/api/admin/submissions/:id/correct', requireAdmin, (req, res) => {
  const sub = db.prepare('SELECT * FROM submissions WHERE id=?').get(req.params.id);
  if (!sub) return res.status(404).json({ error: 'انٹری نہیں ملی' });
  const count = parseInt((req.body || {}).count, 10);
  if (!Number.isInteger(count) || count < 0 || count > 1000000) return res.status(400).json({ error: 'درست تعداد لکھیں' });
  db.prepare('UPDATE submissions SET count=?, updated_at=datetime(\'now\') WHERE id=?').run(count, sub.id);
  db.prepare('INSERT INTO corrections (submission_id,member_id,date,old_count,new_count,note,by_admin) VALUES (?,?,?,?,?,?,?)')
    .run(sub.id, sub.member_id, sub.date, sub.count, count, 'منتظم کی تصحیح', req.member.id);
  res.json({ ok: true });
});
app.delete('/api/admin/submissions/:id', requireAdmin, (req, res) => {
  const sub = db.prepare('SELECT * FROM submissions WHERE id=?').get(req.params.id);
  if (!sub) return res.status(404).json({ error: 'انٹری نہیں ملی' });
  db.prepare('INSERT INTO corrections (submission_id,member_id,date,old_count,new_count,note,by_admin) VALUES (?,?,?,?,?,?,?)')
    .run(sub.id, sub.member_id, sub.date, sub.count, 0, 'منتظم نے انٹری حذف کی', req.member.id);
  db.prepare('DELETE FROM submissions WHERE id=?').run(sub.id);
  res.json({ ok: true });
});
// generic CRUD for content tables
function crud(table, fields) {
  app.post(`/api/admin/${table}`, requireAdmin, (req, res) => {
    const vals = fields.map(f => (req.body || {})[f] ?? null);
    const r = db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`).run(...vals);
    res.json({ ok: true, id: r.lastInsertRowid });
  });
  app.put(`/api/admin/${table}/:id`, requireAdmin, (req, res) => {
    const vals = fields.map(f => (req.body || {})[f] ?? null);
    db.prepare(`UPDATE ${table} SET ${fields.map(f => `${f}=?`).join(',')} WHERE id=?`).run(...vals, req.params.id);
    res.json({ ok: true });
  });
  app.delete(`/api/admin/${table}/:id`, requireAdmin, (req, res) => {
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(req.params.id);
    res.json({ ok: true });
  });
}
crud('hadiths', ['arabic', 'urdu', 'book', 'reference', 'explanation']);
crud('special_days', ['title', 'person', 'hijri_month', 'day_from', 'day_to', 'kind', 'teaching']);
crud('media', ['kind', 'title', 'person', 'topic', 'url', 'sort']);
crud('announcements', ['text', 'active']);
app.post('/api/admin/reports/generate', requireAdmin, (req, res) => {
  const ym = (req.body || {}).ym || pktMonthStr();
  res.json({ ok: true, report: generateMonthlyReport(ym) });
});
app.get('/api/admin/reports/:ym', requireAdmin, (req, res) => {
  const r = db.prepare('SELECT * FROM monthly_reports WHERE ym=?').get(req.params.ym);
  if (!r) return res.status(404).json({ error: 'رپورٹ نہیں ملی' });
  res.json({ ym: r.ym, total: r.total, per_member: JSON.parse(r.per_member || '[]'), generated_at: r.generated_at });
});
app.post('/api/admin/settings', requireAdmin, (req, res) => {
  const allowed = ['leaderboard_public', 'zuhr_start', 'hijri_adjust', 'markaz_name', 'markaz_intro', 'markaz_timings', 'markaz_holiday'];
  for (const k of allowed) if ((req.body || {})[k] !== undefined) setSetting(k, req.body[k]);
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`ایک قدم نیکی کی طرف — server running on port ${PORT}`));
