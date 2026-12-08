# ایک قدم نیکی کی طرف — Ek Qadam Neki Ki Tarf

Standalone, deployable copy of the Durood Shareef community website.
One Node.js server serves everything: the Urdu RTL website, the JSON API, the
installable PWA app, and the SQLite database. No build step.

- **Stack:** Node.js ≥ 22 (uses the built-in `node:sqlite`), Express 4, vanilla HTML/CSS/JS.
- **Database:** a single SQLite file at `data/ek-qadam.db` (created automatically on first run).
- **Font:** Noto Nastaliq Urdu is **self-hosted** in `public/fonts/` (copied from a local
  system install, SIL Open Font License). Google Fonts is **not** used anywhere.

## Run locally

```bash
npm install
npm start          # http://localhost:3000
```

Port: set `PORT` env var if 3000 is taken. Database location: set `DB_PATH` env var
to move the SQLite file.

## First admin account

Two ways — use either:

1. **Env bootstrap (recommended for hosting):** start the server once with
   `ADMIN_MOBILE=03xxxxxxxxx ADMIN_PASSWORD=yourpassword npm start`.
   That mobile number becomes the admin account (or is promoted to admin if it
   already exists). Log in with that mobile + password, then open **منتظم ڈیش بورڈ**.
2. **First-run setup page:** while no admin exists, the homepage shows
   «منتظم کا پہلا کھاتہ بنائیں». The first person to complete it becomes admin;
   the endpoint refuses everyone after that.

Registration for members is **instant** — no admin approval step. Admins can
deactivate/reactivate any member from the dashboard.

## Test

```bash
npm test           # boots a throwaway server + DB and runs 49 end-to-end checks
```

Covers: registration, 100 + 101 = 201 community total, same-day resubmit
confirmation + replace (never double-counts), a count of exactly 1, private
dashboards, admin correction history, monthly report generation, Mirpur prayer
times for 2026-12-06 (Fajr 5:26, Sunrise 6:54, Asr 3:20, Maghrib 4:58, Isha 6:26)
and Hijri 25 Jumada al-Akhirah 1448 for the same date.

## Features (mirrors the main Muse website)

- Urdu RTL, mobile-first, large text/buttons; emerald / white / cream / gold.
- Homepage order: slim Hijri+Gregorian date line (Mirpur) → Bismillah (gold on
  deep green) → Madinah/Gumbad-e-Khazra hero (inline SVG, no external images) →
  Durood section → prayer times → community statistics → special days →
  announcements → daily Hadith → leaderboard → gallery/Naat → small
  Illiyeen Markaz-e-Ilm section at the bottom.
- Prayer times computed daily in code for Mirpur (33.1478, 73.7519),
  Karachi 18°/18° convention, Hanafi Asr. **Zuhr is displayed at 12:30** by
  admin instruction (setting `zuhr_start`, adjustable in the admin dashboard,
  11:00–15:00). Current prayer is highlighted with a live countdown to the next
  prayer. No prayer end-times are shown anywhere.
- Daily Hadith rotates automatically from 7 verified ahadith (Sahih Muslim 408 &
  223, Sahih Bukhari 1, 5027 & 13/10 refs, Tirmidhi 484).
- 28 Islamic special days (Urs / Youm-e-Wisaal / historic days) keyed to the
  Hijri date, shown in a banner under the prayer card, with a ±1 day Hijri
  adjustment setting for moon-sighting differences. Admin can add/edit/delete.
- Gallery (bayans) and Naat sections link to **official YouTube channel pages**
  verified by web search. For two personalities (Syed Muzaffar Hussain Shah,
  Hafiz Tahir Qadri, Farhan Ali Qadri) no single official channel URL could be
  verified, so their cards link to a YouTube search for their name instead of a
  guessed channel — the admin can replace these links from the dashboard.
- Monthly leaderboard (Top 10) with an admin public/private toggle; monthly
  reports are generated and stored permanently (the previous month's report is
  also auto-generated on the first visit of a new month).
- PWA: `manifest.webmanifest` + generated emerald-dome icons (192/512 PNG) +
  service worker. Members can install it like an app; it uses the **same**
  server and data. There is deliberately **no** on-site app-download
  instructions banner.

## Deploy free: GitHub + Render

Target repo: `Imranmoiz1122/ek-qadam-neki-ki-tarf` (push this folder as-is;
`node_modules/` and `data/` are git-ignored).

1. Create the repo on GitHub and push this folder to it.
2. On [render.com](https://render.com): **New → Web Service → connect the repo**.
   - Runtime: Node, Build command: `npm install`, Start command: `npm start`.
   - Instance type: Free.
3. In **Environment**, set:
   - `ADMIN_MOBILE` and `ADMIN_PASSWORD` (your admin login),
   - `DB_PATH=/var/data/ek-qadam.db` **only if** you attach a disk (see below).
4. Deploy. Render gives a public `https://<name>.onrender.com` link — that is
   the link/app address to share in the WhatsApp group.

### ⚠️ Honest limitation: free-tier storage

SQLite data lives in a file on the server disk. **Render's free tier has an
ephemeral filesystem** — every redeploy/restart wipes `data/ek-qadam.db`, which
would erase member accounts and Durood records. Options, in order of simplicity:

- **Render paid disk** (not free): attach a persistent disk, mount it at
  `/var/data`, set `DB_PATH=/var/data/ek-qadam.db`. This is the simplest fix.
- **A host with a persistent free disk** (e.g. a small VPS free tier, or
  Koyeb/Fly.io volumes where available): run the same `npm start` and keep
  `DB_PATH` on the persistent volume.
- **Backups:** whatever host you choose, download/copy `ek-qadam.db`
  regularly — it is the entire community record in one file.

No hosted-Postgres adapter is included in this copy; the code as shipped is
SQLite-only, and it was tested exactly as shipped.

## Files

```
server.js            Express server + API + auth + admin + reports (single file)
lib/prayer.js        Mirpur prayer-time calculation + arithmetic Hijri calendar
lib/seed.js          7 ahadith, 28 special days, gallery/Naat links, default settings
public/              index.html, app.js, style.css, sw.js, manifest, fonts/, icons/
data/                SQLite database (auto-created; git-ignored)
test.js              end-to-end test suite (npm test)
scripts-make-icons.js  one-off generator used to create the PWA icons
```
