// Prayer times (Mirpur, Azad Kashmir) + arithmetic Hijri calendar.
// Calculation convention: University of Islamic Sciences, Karachi — Fajr/Isha 18°,
// Asr Hanafi (shadow factor 2). Computed fresh for every date; nothing hard-coded.

const LAT = 33.1478, LNG = 73.7519, TZ = 5; // Mirpur, Asia/Karachi (UTC+5, no DST)

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const sin = d => Math.sin(d * D2R), cos = d => Math.cos(d * D2R), tan = d => Math.tan(d * D2R);
const asin = x => Math.asin(x) * R2D, acos = x => Math.acos(x) * R2D, atan2 = (y, x) => Math.atan2(y, x) * R2D;
const fix360 = a => ((a % 360) + 360) % 360;
const fix24 = a => ((a % 24) + 24) % 24;

function julian(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}

function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fix360(357.529 + 0.98560028 * D);
  const q = fix360(280.459 + 0.98564736 * D);
  const L = fix360(q + 1.915 * sin(g) + 0.020 * sin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = atan2(cos(e) * sin(L), cos(L)) / 15;
  const decl = asin(sin(e) * sin(L));
  const eqt = q / 15 - fix24(RA);
  return { decl, eqt };
}

function midDay(jd, t) { return fix24(12 - sunPosition(jd + t).eqt); }
function sunAngleTime(jd, angle, t, dir) {
  const { decl } = sunPosition(jd + t);
  const noon = midDay(jd, t);
  const x = (-sin(angle) - sin(decl) * sin(LAT)) / (cos(decl) * cos(LAT));
  if (x < -1 || x > 1) return NaN;
  const T = acos(x) / 15;
  return dir === 'ccw' ? noon - T : noon + T;
}
function asrTime(jd, factor, t) {
  const { decl } = sunPosition(jd + t);
  const angle = -Math.atan(1 / (factor + tan(Math.abs(LAT - decl)))) * R2D;
  return sunAngleTime(jd, angle, t, 'cw');
}

// All times returned as minutes since midnight (PKT), rounded.
function prayerTimes(date /* Date, PKT calendar day */) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1, d = date.getUTCDate();
  const jd = julian(y, m, d) - LNG / (15 * 24);
  const adj = t => fix24(t + TZ - LNG / 15);
  const mins = h => Math.round(fix24(h) * 60);
  const fajr = mins(adj(sunAngleTime(jd, 18, 0.25, 'ccw')));
  const sunrise = mins(adj(sunAngleTime(jd, 0.833, 0.25, 'ccw')));
  const zuhrAstro = mins(adj(midDay(jd, 0.5)));
  const asr = mins(adj(asrTime(jd, 2, 0.75)));
  const maghrib = mins(adj(sunAngleTime(jd, 0.833, 0.75, 'cw')));
  const isha = mins(adj(sunAngleTime(jd, 18, 0.75, 'cw')));
  const ishraq = sunrise + 20;
  const chasht = Math.round((ishraq + zuhrAstro) / 2);
  const awwabeen = maghrib + 20;
  // Tahajjud: start of the last third of the night (Maghrib -> next Fajr).
  const next = new Date(date.getTime() + 86400000);
  const fajrNext = prayerTimesRaw(next).fajr + 1440;
  const tahajjud = Math.round(maghrib + (2 / 3) * (fajrNext - maghrib)) % 1440;
  return { fajr, sunrise, ishraq, chasht, zuhrAstro, asr, maghrib, awwabeen, isha, tahajjud };
}
function prayerTimesRaw(date) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1, d = date.getUTCDate();
  const jd = julian(y, m, d) - LNG / (15 * 24);
  const adj = t => fix24(t + TZ - LNG / 15);
  return { fajr: Math.round(adj(sunAngleTime(jd, 18, 0.25, 'ccw')) * 60) };
}

// ---------- Arithmetic (tabular civil) Hijri calendar ----------
function gregToJd(y, m, d) { return julian(y, m, d); } // julian() above returns JD at 00:00 (ends .5)
// Tabular civil Hijri, anchored on a verified date: 27 Jun 2025 = 1 Muharram 1447
// (JD at 00:00 that day = 2460853.5). Leap years in the 30-year cycle: (11y+14) mod 30 < 11.
const EPOCH_JD_INT = 2460853, EPOCH_YEAR = 1447;
const isLeapHijri = y => ((11 * y + 14) % 30) < 11;
const hijriYearLen = y => (isLeapHijri(y) ? 355 : 354);
function hijriMonthLen(y, m) {
  if (m === 12) return isLeapHijri(y) ? 30 : 29;
  return m % 2 === 1 ? 30 : 29;
}
function jdToHijri(jd) {
  let days = Math.floor(jd) - EPOCH_JD_INT; // 0-based days since 1 Muharram EPOCH_YEAR
  let year = EPOCH_YEAR;
  while (days >= hijriYearLen(year)) { days -= hijriYearLen(year); year++; }
  while (days < 0) { year--; days += hijriYearLen(year); }
  let month = 1;
  while (days >= hijriMonthLen(year, month)) { days -= hijriMonthLen(year, month); month++; }
  return { year, month, day: days + 1 };
}
function hijriOf(date /* Date UTC */, adjustDays = 0) {
  const jd = gregToJd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()) + adjustDays;
  return jdToHijri(jd);
}

const HIJRI_MONTHS = ['محرم الحرام', 'صفر المظفر', 'ربیع الاول', 'ربیع الثانی', 'جمادی الاولیٰ', 'جمادی الآخرہ', 'رجب المرجب', 'شعبان المعظم', 'رمضان المبارک', 'شوال المکرم', 'ذی القعدہ', 'ذی الحجہ'];
const URDU_MONTHS_GREG = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
const URDU_WEEKDAYS = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'];

function fmtTime(mins) {
  mins = ((mins % 1440) + 1440) % 1440;
  let h = Math.floor(mins / 60); const mm = mins % 60;
  const ampm = h < 12 ? 'صبح' : 'دوپہر/شام';
  let h12 = h % 12; if (h12 === 0) h12 = 12;
  return { h12, mm, ampm, str: `${h12}:${String(mm).padStart(2, '0')}` };
}

module.exports = { prayerTimes, hijriOf, HIJRI_MONTHS, URDU_MONTHS_GREG, URDU_WEEKDAYS, fmtTime, LAT, LNG };
