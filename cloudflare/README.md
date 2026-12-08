# ایک قدم نیکی کی طرف — Cloudflare Workers + D1 version

This folder is a **behaviour-for-behaviour port** of the original standalone
site in `~/workspace/ek-qadam-deploy/` (Express + `node:sqlite`) to
**Cloudflare Workers + D1**, so the app can run on Cloudflare's free tier:

- **No credit card** is needed for a Cloudflare free account.
- **D1 is persistent** SQLite-compatible storage — unlike free tiers with
  ephemeral disks, a restart/redeploy can **never** wipe the members' Durood
  records. Everything (members, submissions, corrections, monthly reports)
  lives in D1.
- The same Urdu RTL site, the same API, the same rules: instant-active
  registration, one Durood entry per member per day (same-day resubmit asks
  for confirmation and **replaces**, never double-counts), private member
  dashboards, full admin dashboard, Mirpur prayer times (Zuhr displayed at
  12:30 from the admin setting), arithmetic Hijri calendar with ±1-day admin
  adjustment, daily-rotating verified Hadith, 28 Islamic special days,
  gallery/Naat sections and the small Markaz section at the bottom.

## Layout

```
cloudflare/
  wrangler.toml        Worker config: name, entry, [assets], [[d1_databases]] binding DB
  schema.sql           Full D1 schema + seed data (7 ahadith, 28 special days,
                       9 gallery/Naat links, default settings) — run once on a fresh DB
  src/
    worker.js          The whole API (same routes/JSON/messages as ../server.js)
    prayer.js          Mirpur prayer calculation + Hijri calendar (pure JS, ported as-is)
    seed.js            Seed content (same data as ../lib/seed.js)
  public/              The original frontend, copied verbatim (index.html, app.js,
                       style.css, self-hosted Nastaliq fonts, icons, manifest, sw.js)
  test/
    harness.mjs        D1/assets shim over node:sqlite for offline testing
    test.mjs           Functional test suite (same checks as ../test.js + extras)
  scripts/
    generate-schema.mjs  Regenerates schema.sql from src/seed.js (npm run schema)
```

Platform differences (internals only — behaviour is identical):

- Passwords are hashed with **WebCrypto PBKDF2** (SHA-256, 100,000 iterations,
  per-user random salt) because Node's `crypto.scrypt` does not exist on
  Workers. Password hashes are therefore **not interchangeable** with the Node
  version — this port starts from a fresh D1 database anyway.
- Sessions work exactly as before: a random 64-hex token stored in the D1
  `sessions` table, sent as an `HttpOnly` cookie.
- The optional env admin bootstrap also exists: set Worker secrets
  `ADMIN_MOBILE` / `ADMIN_PASSWORD` and that mobile becomes admin (or just use
  the first-run «منتظم کا پہلا کھاتہ بنائیں» setup on the homepage).

## Local test

No Cloudflare account needed:

```bash
cd cloudflare
npm install
npm test        # 66 checks: runs the real Worker against a node:sqlite-backed
                # D1 shim initialised from schema.sql — registration, Durood
                # 100+101=201, confirm-replace, privacy, admin, prayer/Hijri
```

Or run it exactly as Cloudflare will (miniflare, real local D1 + assets):

```bash
npx wrangler d1 execute ek-qadam-db --local --file=schema.sql
npx wrangler dev        # http://localhost:8787
```

## Deploy — Cloudflare dashboard GitHub flow (Workers Builds)

1. **Push this code to GitHub.** If the repository root is the parent
   `ek-qadam-deploy/` folder, remember the project lives in the `cloudflare/`
   subfolder (step 4 asks for it as the *root directory*).
2. **Create the D1 database:** Cloudflare dashboard → **Storage & Databases →
   D1 → Create database**, name it `ek-qadam-db`. Open it and copy its
   **database ID**.
3. **Put the real ID in `wrangler.toml`:** replace
   `REPLACE_WITH_YOUR_D1_DATABASE_ID` in the `[[d1_databases]]` block with the
   ID from step 2, and commit/push that change.
4. **Connect the repo:** dashboard → **Workers & Pages → Create → Workers →
   Import a repository** (Workers Builds) → authorise GitHub and select the
   repository. Build settings:
   - **Project name:** `ek-qadam-neki-ki-tarf`
   - **Root directory:** `cloudflare` (leave empty if the repo root *is* this folder)
   - **Build command:** `npm install` (or leave empty — there is no build step)
   - **Deploy command:** `npx wrangler deploy`
   Then **Save and Deploy**.
5. **Load the schema + seed data:** dashboard → **Storage & Databases → D1 →
   ek-qadam-db → Console**, paste the whole contents of `schema.sql` and run
   it. (CLI alternative: `npx wrangler d1 execute ek-qadam-db --remote --file=schema.sql`.)
   Run it **once**, on the fresh database. Safety net: even if this step is
   skipped, the Worker seeds empty tables itself on first use, exactly like
   the original.
6. **Check the bindings:** your Worker → **Settings → Bindings** should list
   `DB` (D1) and `ASSETS` (static assets) — both come from `wrangler.toml`.
   If they are missing, add them there manually with those exact names.
7. **Open the site** at `https://ek-qadam-neki-ki-tarf.<your-subdomain>.workers.dev`
   and claim the admin account from the homepage link
   «منتظم کا پہلا کھاتہ بنائیں» (it disappears once an admin exists).
   Members can then register instantly — no approval step — and only the app
   link needs to be shared with the group.

## Notes

- Free-tier fit: the site is one Worker + one D1 database + static assets,
  all inside Cloudflare's free allowances for a community-sized group.
- `schema.sql` is generated from `src/seed.js`; after editing seed content run
  `npm run schema` so the two never drift.
- The original Node version in the parent folder is untouched and still works
  (`npm start` there) — this folder is an additional deployment option, not a
  replacement.
