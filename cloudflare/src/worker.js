// ایک قدم نیکی کی طرف — Durood Shareef community platform (Cloudflare Workers + D1 port)
// Behaviour-for-behaviour port of ../server.js (Express + node:sqlite):
// same routes, same JSON shapes, same Urdu messages, same rules.
// Differences are only the platform plumbing:
//   - D1 (env.DB) instead of node:sqlite — same tables, same SQL.
//   - WebCrypto PBKDF2 password hashing instead of Node scrypt.
//   - Sessions are random tokens in the D1 `sessions` table + HttpOnly cookie (same as original).
//   - Static frontend (copied verbatim into ../public) is served by Workers static assets.
import * as P from './prayer.js';
import { HADITHS, SPECIAL_DAYS, MEDIA, DEFAULT_SETTINGS } from './seed.js';

// ---------- tiny D1 helpers (mirroring node:sqlite prepare/get/all/run) ----------
const q1 = async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).first();
const qAll = async (env, sql, ...params) => (await env.DB.prepare(sql).bind(...params).all()).results || [];
const qRun = async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).run();

// ---------- seed (only when tables are empty — same rule as the original) ----------
let seedPromise = null;
function ensureSeeded(env) {
  if (!seedPromise) {
    seedPromise = (async () => {
      if ((await q1(env, 'SELECT COUNT(*) AS c FROM hadiths')).c === 0) {
        for (const h of HADITHS)
          await qRun(env, 'INSERT INTO hadiths (arabic,urdu,book,reference,explanation) VALUES (?,?,?,?,?)', h.arabic, h.urdu, h.book, h.reference, h.explanation);
      }
      if ((await q1(env, 'SELECT COUNT(*) AS c FROM special_days')).c === 0) {
        for (const s of SPECIAL_DAYS)
          await qRun(env, 'INSERT INTO special_days (title,person,hijri_month,day_from,day_to,kind,teaching) VALUES (?,?,?,?,?,?,?)', s.title, s.person, s.hijri_month, s.day_from, s.day_to, s.kind, s.teaching);
      }
      if ((await q1(env, 'SELECT COUNT(*) AS c FROM media')).c === 0) {
        for (let i = 0; i < MEDIA.length; i++) {
          const m = MEDIA[i];
          await qRun(env, 'INSERT INTO media (kind,title,person,topic,url,sort) VALUES (?,?,?,?,?,?)', m.kind, m.title, m.person, m.topic, m.url, i);
        }
      }
      for (const [k, v] of Object.entries(DEFAULT_SETTINGS))
        await qRun(env, 'INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', k, v);
    })().catch(err => { seedPromise = null; throw err; });
  }
  return seedPromise;
}

// ---------- settings helpers ----------
const getSetting = async (env, k, dflt) => {
  const r = await q1(env, 'SELECT value FROM settings WHERE key=?', k);
  return r ? r.value : dflt;
};
const setSetting = (env, k, v) =>
  qRun(env, 'INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));

// ---------- password hashing (WebCrypto PBKDF2 — Node crypto is unavailable on Workers) ----------
const PBKDF2_ITERATIONS = 100000;
const enc = new TextEncoder();
const toHex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = hex => Uint8Array.from(hex.match(/.{2}/g).map(b => parseInt(b, 16)));
const randomHex = n => toHex(crypto.getRandomValues(new Uint8Array(n)));
function timingSafeEqualStr(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function hashPass(pass, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, key, 256);
  return toHex(bits);
}

// ---------- admin bootstrap via env secrets (optional; mirrors the original env bootstrap) ----------
// Set ADMIN_MOBILE + ADMIN_PASSWORD as Worker secrets/vars and that number becomes admin.
let bootstrapDone = false;
async function bootstrapAdmin(env) {
  if (bootstrapDone || !env.ADMIN_MOBILE || !env.ADMIN_PASSWORD) return;
  bootstrapDone = true;
  const mobile = String(env.ADMIN_MOBILE), pass = String(env.ADMIN_PASSWORD);
  const salt = randomHex(16);
  const hash = await hashPass(pass, salt);
  const ex = await q1(env, 'SELECT id FROM members WHERE mobile=?', mobile);
  if (ex) await qRun(env, "UPDATE members SET pass_hash=?, salt=?, role='admin', active=1 WHERE id=?", hash, salt, ex.id);
  else await qRun(env, "INSERT INTO members (name,mobile,pass_hash,salt,role) VALUES (?,?,?,?,'admin')", 'منتظم', mobile, hash, salt);
}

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
async function makeSession(env, memberId) {
  const token = randomHex(32);
  await qRun(env, 'INSERT INTO sessions (token, member_id) VALUES (?,?)', token, memberId);
  return token;
}
async function memberFromReq(env, request) {
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(/ekq_session=([a-f0-9]{64})/);
  if (!m) return null;
  const row = await q1(env, 'SELECT mem.* FROM sessions s JOIN members mem ON mem.id=s.member_id WHERE s.token=?', m[1]);
  return row || null;
}
const sessionCookie = token => `ekq_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`;

// ---------- aggregation helpers ----------
const sumWhere = async (env, where, params) =>
  (await q1(env, `SELECT COALESCE(SUM(count),0) AS t FROM submissions ${where}`, ...params)).t;
async function communityStats(env) {
  const today = pktDateStr(), month = pktMonthStr();
  return {
    today: await sumWhere(env, 'WHERE date=?', [today]),
    month: await sumWhere(env, "WHERE substr(date,1,7)=?", [month]),
    total: await sumWhere(env, '', []),
    members: (await q1(env, 'SELECT COUNT(*) AS c FROM members WHERE active=1')).c
  };
}
async function memberTotals(env, memberId) {
  const today = pktDateStr(), month = pktMonthStr(), wk = weekStartStr();
  return {
    today: await sumWhere(env, 'WHERE member_id=? AND date=?', [memberId, today]),
    week: await sumWhere(env, 'WHERE member_id=? AND date>=?', [memberId, wk]),
    month: await sumWhere(env, "WHERE member_id=? AND substr(date,1,7)=?", [memberId, month]),
    total: await sumWhere(env, 'WHERE member_id=?', [memberId])
  };
}
function leaderboard(env, ym = pktMonthStr()) {
  return qAll(env, `
    SELECT mem.name AS name, SUM(s.count) AS total FROM submissions s
    JOIN members mem ON mem.id=s.member_id
    WHERE substr(s.date,1,7)=? GROUP BY s.member_id ORDER BY total DESC LIMIT 10`, ym);
}
async function generateMonthlyReport(env, ym) {
  const total = await sumWhere(env, "WHERE substr(date,1,7)=?", [ym]);
  const per = await qAll(env, `
    SELECT mem.name AS name, SUM(s.count) AS total FROM submissions s JOIN members mem ON mem.id=s.member_id
    WHERE substr(s.date,1,7)=? GROUP BY s.member_id ORDER BY total DESC`, ym);
  await qRun(env, "INSERT INTO monthly_reports (ym,total,per_member) VALUES (?,?,?) ON CONFLICT(ym) DO UPDATE SET total=excluded.total, per_member=excluded.per_member, generated_at=datetime('now')",
    ym, total, JSON.stringify(per));
  return { ym, total, per_member: per };
}
async function autoReportPastMonth(env) {
  const now = pktNow();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const ym = pktMonthStr(prev);
  const has = (await q1(env, "SELECT COUNT(*) AS c FROM submissions WHERE substr(date,1,7)=?", ym)).c;
  const done = (await q1(env, 'SELECT COUNT(*) AS c FROM monthly_reports WHERE ym=?', ym)).c;
  if (has > 0 && done === 0) await generateMonthlyReport(env, ym);
}

// ---------- prayer payload ----------
async function prayerPayload(env) {
  const now = pktNow();
  const dateUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const t = P.prayerTimes(dateUTC);
  const zuhrStart = Math.min(900, Math.max(660, parseInt(await getSetting(env, 'zuhr_start', '750'), 10) || 750));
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
  const adj = parseInt(await getSetting(env, 'hijri_adjust', '0'), 10) || 0;
  const hijri = P.hijriOf(dateUTC, adj);
  return {
    rows, zuhrAstro: P.fmtTime(t.zuhrAstro).str,
    hijri, hijriStr: `${hijri.day} ${P.HIJRI_MONTHS[hijri.month - 1]} ${hijri.year}ھ`,
    gregStr: `${P.URDU_WEEKDAYS[now.getUTCDay()]}، ${now.getUTCDate()} ${P.URDU_MONTHS_GREG[now.getUTCMonth()]} ${now.getUTCFullYear()}`,
    nowMins: now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60
  };
}
async function specialDaysToday(env) {
  const now = pktNow();
  const dateUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const adj = parseInt(await getSetting(env, 'hijri_adjust', '0'), 10) || 0;
  const h = P.hijriOf(dateUTC, adj);
  const today = await qAll(env, 'SELECT * FROM special_days WHERE hijri_month=? AND day_from<=? AND day_to>=?', h.month, h.day, h.day);
  // next upcoming within 40 days
  let upcoming = null;
  for (let i = 1; i <= 40 && !upcoming; i++) {
    const d2 = new Date(dateUTC.getTime() + i * 86400000);
    const h2 = P.hijriOf(d2, adj);
    const hit = await qAll(env, 'SELECT * FROM special_days WHERE hijri_month=? AND day_from=?', h2.month, h2.day);
    if (hit.length) upcoming = { ...hit[0], inDays: i };
  }
  return { today, upcoming };
}
async function hadithOfDay(env) {
  const all = await qAll(env, 'SELECT * FROM hadiths ORDER BY id');
  if (!all.length) return null;
  const now = pktNow();
  const dayIndex = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86400000);
  return all[dayIndex % all.length];
}

// ---------- HTTP plumbing ----------
function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders }
  });
}
const errJson = (status, error) => json({ error }, status);
async function readBody(request) {
  try { return (await request.json()) || {}; } catch { return {}; }
}

// Auth guards — return { member } or { response } (same status codes/messages as the original).
async function requireLogin(env, request) {
  const mem = await memberFromReq(env, request);
  if (!mem) return { response: errJson(401, 'پہلے لاگ اِن کریں') };
  if (!mem.active) return { response: errJson(403, 'یہ کھاتہ غیر فعال ہے، منتظم سے رابطہ کریں') };
  return { member: mem };
}
async function requireAdmin(env, request) {
  const r = await requireLogin(env, request);
  if (r.response) return r;
  if (r.member.role !== 'admin') return { response: errJson(403, 'یہ صفحہ صرف منتظم کے لیے ہے') };
  return r;
}

// ---------- route handlers (same paths/shapes as server.js) ----------
async function handleHome(env, request) {
  await autoReportPastMonth(env);
  const mem = await memberFromReq(env, request);
  const lbPublic = (await getSetting(env, 'leaderboard_public', '1')) === '1';
  return json({
    siteName: 'ایک قدم نیکی کی طرف',
    prayer: await prayerPayload(env),
    stats: await communityStats(env),
    special: await specialDaysToday(env),
    announcements: await qAll(env, 'SELECT * FROM announcements WHERE active=1 ORDER BY id DESC LIMIT 5'),
    hadith: await hadithOfDay(env),
    leaderboard: (lbPublic || (mem && mem.role === 'admin')) ? await leaderboard(env) : null,
    leaderboardPublic: lbPublic,
    gallery: await qAll(env, "SELECT * FROM media WHERE kind='bayan' ORDER BY sort"),
    naats: await qAll(env, "SELECT * FROM media WHERE kind='naat' ORDER BY sort"),
    markaz: {
      name: await getSetting(env, 'markaz_name', ''), intro: await getSetting(env, 'markaz_intro', ''),
      timings: await getSetting(env, 'markaz_timings', ''), holiday: await getSetting(env, 'markaz_holiday', '')
    },
    me: mem ? { id: mem.id, name: mem.name, role: mem.role } : null,
    needsAdminSetup: (await q1(env, "SELECT COUNT(*) AS c FROM members WHERE role='admin'")).c === 0
  });
}

async function handleRegister(env, request) {
  const { name, mobile, password } = await readBody(request);
  if (!name || !mobile || !password) return errJson(400, 'نام، موبائل نمبر اور پاس ورڈ لازمی ہیں');
  if (!/^0?3\d{9}$/.test(String(mobile).replace(/[\s-]/g, ''))) return errJson(400, 'درست موبائل نمبر لکھیں (03 سے شروع، 11 ہندسے)');
  if (String(password).length < 6) return errJson(400, 'پاس ورڈ کم از کم 6 حروف کا ہو');
  const mob = String(mobile).replace(/[\s-]/g, '');
  if (await q1(env, 'SELECT id FROM members WHERE mobile=?', mob)) return errJson(409, 'اس موبائل نمبر سے کھاتہ پہلے سے موجود ہے — لاگ اِن کریں');
  const salt = randomHex(16);
  const r = await qRun(env, 'INSERT INTO members (name,mobile,pass_hash,salt) VALUES (?,?,?,?)',
    String(name).trim(), mob, await hashPass(password, salt), salt);
  const token = await makeSession(env, r.meta.last_row_id);
  // instant active — no approval step
  return json({ ok: true, name: String(name).trim() }, 200, { 'Set-Cookie': sessionCookie(token) });
}

async function handleLogin(env, request) {
  const { mobile, password } = await readBody(request);
  const mob = String(mobile || '').replace(/[\s-]/g, '');
  const mem = await q1(env, 'SELECT * FROM members WHERE mobile=?', mob);
  if (!mem || !timingSafeEqualStr(mem.pass_hash, await hashPass(password || '', mem.salt)))
    return errJson(401, 'موبائل نمبر یا پاس ورڈ درست نہیں');
  if (!mem.active) return errJson(403, 'یہ کھاتہ غیر فعال ہے، منتظم سے رابطہ کریں');
  const token = await makeSession(env, mem.id);
  return json({ ok: true, name: mem.name, role: mem.role }, 200, { 'Set-Cookie': sessionCookie(token) });
}

async function handleLogout(env, request) {
  const m = (request.headers.get('cookie') || '').match(/ekq_session=([a-f0-9]{64})/);
  if (m) await qRun(env, 'DELETE FROM sessions WHERE token=?', m[1]);
  return json({ ok: true }, 200, { 'Set-Cookie': 'ekq_session=; HttpOnly; Path=/; Max-Age=0' });
}

// first-run admin setup (works only while no admin exists)
async function handleAdminSetup(env, request) {
  if ((await q1(env, "SELECT COUNT(*) AS c FROM members WHERE role='admin'")).c > 0)
    return errJson(403, 'منتظم پہلے سے موجود ہے');
  const { name, mobile, password } = await readBody(request);
  if (!name || !mobile || !password || String(password).length < 8)
    return errJson(400, 'نام، موبائل اور کم از کم 8 حروف کا پاس ورڈ لازمی ہے');
  const mob = String(mobile).replace(/[\s-]/g, '');
  const salt = randomHex(16);
  const hash = await hashPass(password, salt);
  const ex = await q1(env, 'SELECT id FROM members WHERE mobile=?', mob);
  let id;
  if (ex) { await qRun(env, "UPDATE members SET role='admin', pass_hash=?, salt=? WHERE id=?", hash, salt, ex.id); id = ex.id; }
  else {
    const r = await qRun(env, "INSERT INTO members (name,mobile,pass_hash,salt,role) VALUES (?,?,?,?,'admin')", String(name).trim(), mob, hash, salt);
    id = r.meta.last_row_id;
  }
  const token = await makeSession(env, id);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token) });
}

async function handleSubmit(env, request) {
  const auth = await requireLogin(env, request);
  if (auth.response) return auth.response;
  const body = await readBody(request);
  const count = parseInt(body.count, 10);
  const confirm = !!body.confirm;
  if (!Number.isInteger(count) || count < 1 || count > 1000000)
    return errJson(400, 'درست تعداد لکھیں (1 یا اس سے زیادہ)');
  const today = pktDateStr();
  const existing = await q1(env, 'SELECT * FROM submissions WHERE member_id=? AND date=?', auth.member.id, today);
  if (existing && !confirm)
    return json({ needsConfirm: true, existingCount: existing.count });
  if (existing) {
    await qRun(env, "UPDATE submissions SET count=?, updated_at=datetime('now') WHERE id=?", count, existing.id);
    await qRun(env, 'INSERT INTO corrections (submission_id,member_id,date,old_count,new_count,note,by_admin) VALUES (?,?,?,?,?,?,?)',
      existing.id, auth.member.id, today, existing.count, count, 'ممبر نے خود تصحیح کی', auth.member.id);
  } else {
    await qRun(env, 'INSERT INTO submissions (member_id,date,count) VALUES (?,?,?)', auth.member.id, today, count);
  }
  return json({
    ok: true, message: 'ماشاءاللہ! آپ کا درودِ پاک کامیابی سے درج ہو گیا ہے۔ اللہ تعالیٰ قبول فرمائے۔',
    my: await memberTotals(env, auth.member.id), stats: await communityStats(env)
  });
}

async function handleMy(env, request) {
  const auth = await requireLogin(env, request);
  if (auth.response) return auth.response;
  const id = auth.member.id;
  const entries = await qAll(env, 'SELECT date, count FROM submissions WHERE member_id=? ORDER BY date DESC LIMIT 60', id);
  const monthly = await qAll(env, "SELECT substr(date,1,7) AS ym, SUM(count) AS total FROM submissions WHERE member_id=? GROUP BY ym ORDER BY ym DESC LIMIT 12", id);
  return json({ name: auth.member.name, totals: await memberTotals(env, id), entries, monthly, stats: await communityStats(env) });
}

// ---------- admin ----------
async function handleAdminOverview(env, request) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  return json({
    stats: await communityStats(env),
    members: await qAll(env, 'SELECT id,name,mobile,role,active,created_at FROM members ORDER BY id'),
    submissions: await qAll(env, `
      SELECT s.id, s.date, s.count, mem.name, mem.id AS member_id FROM submissions s
      JOIN members mem ON mem.id=s.member_id ORDER BY s.date DESC, s.id DESC LIMIT 100`),
    corrections: await qAll(env, 'SELECT * FROM corrections ORDER BY id DESC LIMIT 50'),
    reports: await qAll(env, 'SELECT id,ym,total,generated_at FROM monthly_reports ORDER BY ym DESC'),
    settings: {
      leaderboard_public: await getSetting(env, 'leaderboard_public', '1'),
      zuhr_start: await getSetting(env, 'zuhr_start', '750'),
      hijri_adjust: await getSetting(env, 'hijri_adjust', '0'),
      markaz_name: await getSetting(env, 'markaz_name', ''), markaz_intro: await getSetting(env, 'markaz_intro', ''),
      markaz_timings: await getSetting(env, 'markaz_timings', ''), markaz_holiday: await getSetting(env, 'markaz_holiday', '')
    },
    hadiths: await qAll(env, 'SELECT * FROM hadiths ORDER BY id'),
    specialDays: await qAll(env, 'SELECT * FROM special_days ORDER BY hijri_month, day_from'),
    media: await qAll(env, 'SELECT * FROM media ORDER BY kind, sort'),
    announcements: await qAll(env, 'SELECT * FROM announcements ORDER BY id DESC')
  });
}

async function handleMemberActive(env, request, id) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const body = await readBody(request);
  await qRun(env, 'UPDATE members SET active=? WHERE id=?', body.active ? 1 : 0, id);
  return json({ ok: true });
}

async function handleCorrectSubmission(env, request, id) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const sub = await q1(env, 'SELECT * FROM submissions WHERE id=?', id);
  if (!sub) return errJson(404, 'انٹری نہیں ملی');
  const body = await readBody(request);
  const count = parseInt(body.count, 10);
  if (!Number.isInteger(count) || count < 0 || count > 1000000) return errJson(400, 'درست تعداد لکھیں');
  await qRun(env, "UPDATE submissions SET count=?, updated_at=datetime('now') WHERE id=?", count, sub.id);
  await qRun(env, 'INSERT INTO corrections (submission_id,member_id,date,old_count,new_count,note,by_admin) VALUES (?,?,?,?,?,?,?)',
    sub.id, sub.member_id, sub.date, sub.count, count, 'منتظم کی تصحیح', auth.member.id);
  return json({ ok: true });
}

async function handleDeleteSubmission(env, request, id) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const sub = await q1(env, 'SELECT * FROM submissions WHERE id=?', id);
  if (!sub) return errJson(404, 'انٹری نہیں ملی');
  await qRun(env, 'INSERT INTO corrections (submission_id,member_id,date,old_count,new_count,note,by_admin) VALUES (?,?,?,?,?,?,?)',
    sub.id, sub.member_id, sub.date, sub.count, 0, 'منتظم نے انٹری حذف کی', auth.member.id);
  await qRun(env, 'DELETE FROM submissions WHERE id=?', sub.id);
  return json({ ok: true });
}

// generic CRUD for content tables (same tables/fields as the original)
const CRUD_TABLES = {
  hadiths: ['arabic', 'urdu', 'book', 'reference', 'explanation'],
  special_days: ['title', 'person', 'hijri_month', 'day_from', 'day_to', 'kind', 'teaching'],
  media: ['kind', 'title', 'person', 'topic', 'url', 'sort'],
  announcements: ['text', 'active']
};
async function handleCrud(env, request, table, id) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const fields = CRUD_TABLES[table];
  if (request.method === 'POST') {
    const body = await readBody(request);
    const vals = fields.map(f => body[f] ?? null);
    const r = await qRun(env, `INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`, ...vals);
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (request.method === 'PUT') {
    const body = await readBody(request);
    const vals = fields.map(f => body[f] ?? null);
    await qRun(env, `UPDATE ${table} SET ${fields.map(f => `${f}=?`).join(',')} WHERE id=?`, ...vals, id);
    return json({ ok: true });
  }
  // DELETE
  await qRun(env, `DELETE FROM ${table} WHERE id=?`, id);
  return json({ ok: true });
}

async function handleReportGenerate(env, request) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const body = await readBody(request);
  const ym = body.ym || pktMonthStr();
  return json({ ok: true, report: await generateMonthlyReport(env, ym) });
}
async function handleReportGet(env, request, ym) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const r = await q1(env, 'SELECT * FROM monthly_reports WHERE ym=?', ym);
  if (!r) return errJson(404, 'رپورٹ نہیں ملی');
  return json({ ym: r.ym, total: r.total, per_member: JSON.parse(r.per_member || '[]'), generated_at: r.generated_at });
}
async function handleSettings(env, request) {
  const auth = await requireAdmin(env, request);
  if (auth.response) return auth.response;
  const body = await readBody(request);
  const allowed = ['leaderboard_public', 'zuhr_start', 'hijri_adjust', 'markaz_name', 'markaz_intro', 'markaz_timings', 'markaz_holiday'];
  for (const k of allowed) if (body[k] !== undefined) await setSetting(env, k, body[k]);
  return json({ ok: true });
}

// ---------- router ----------
async function handleApi(env, request, url) {
  const path = url.pathname, method = request.method;
  let m;
  if (method === 'GET' && path === '/api/home') return handleHome(env, request);
  if (method === 'POST' && path === '/api/register') return handleRegister(env, request);
  if (method === 'POST' && path === '/api/login') return handleLogin(env, request);
  if (method === 'POST' && path === '/api/logout') return handleLogout(env, request);
  if (method === 'POST' && path === '/api/admin-setup') return handleAdminSetup(env, request);
  if (method === 'POST' && path === '/api/submit') return handleSubmit(env, request);
  if (method === 'GET' && path === '/api/me') {
    const auth = await requireLogin(env, request);
    if (auth.response) return auth.response;
    return json({ id: auth.member.id, name: auth.member.name, role: auth.member.role });
  }
  if (method === 'GET' && path === '/api/my') return handleMy(env, request);
  if (method === 'GET' && path === '/api/admin/overview') return handleAdminOverview(env, request);
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/members\/(\d+)\/active$/))) return handleMemberActive(env, request, m[1]);
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/submissions\/(\d+)\/correct$/))) return handleCorrectSubmission(env, request, m[1]);
  if (method === 'DELETE' && (m = path.match(/^\/api\/admin\/submissions\/(\d+)$/))) return handleDeleteSubmission(env, request, m[1]);
  if (method === 'POST' && path === '/api/admin/reports/generate') return handleReportGenerate(env, request);
  if (method === 'GET' && (m = path.match(/^\/api\/admin\/reports\/([\d-]+)$/))) return handleReportGet(env, request, m[1]);
  if (method === 'POST' && path === '/api/admin/settings') return handleSettings(env, request);
  if ((m = path.match(/^\/api\/admin\/(hadiths|special_days|media|announcements)(?:\/(\d+))?$/))) {
    if (method === 'POST' && !m[2]) return handleCrud(env, request, m[1], null);
    if ((method === 'PUT' || method === 'DELETE') && m[2]) return handleCrud(env, request, m[1], m[2]);
  }
  return errJson(404, 'یہ صفحہ نہیں ملا');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      await ensureSeeded(env);
      await bootstrapAdmin(env);
      return handleApi(env, request, url);
    }
    // Everything else is a static asset (public/), served by Workers static assets.
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  }
};
