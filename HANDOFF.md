# HANDOFF — deploy Born Foundation Attendance

Target: **Vercel (region `bom1`, Mumbai) + Supabase Postgres (region `ap-south-1`, Mumbai)**. Any Postgres 14+ works; Supabase is only used as a managed database. Supabase Auth and the auto-generated APIs are not used.

## 0. Before you start: fill the placeholders

The Born Foundation website could not be reached from the build environment, so **the brand is a placeholder**:

| What | Where | Now |
|---|---|---|
| Brand colours | `src/app/globals.css`, the `/* BRAND TOKENS */` block (`--brand`, `--brand-strong`, `--accent`, light and dark) | navy `#1e3a8a` / blue `#2563eb` |
| Logo | `src/components/app/brand.tsx` (`BrandMark`) and `public/icons/icon.svg` | "B" monogram |
| PWA icons | after replacing `icon.svg`, run `npm run icons` | generated |
| App name / short name | `src/app/manifest.ts`, `src/app/layout.tsx` metadata | "Born Foundation Attendance" / "Born Attend" |
| Cohort, subjects, timetable, people | create them in **Admin → Academics / Timetable / Users**, or adapt `db/seed.ts` | demo data |

Keep `--safe`, `--warn` and `--critical` as they are. They are the attendance status colours and must stay distinct from the brand.

## 1. Database (Supabase)

1. Create a project in **Mumbai (ap-south-1)**. Save the database password.
2. In **Project Settings → Database**, copy:
   - **Direct connection** (port 5432, user `postgres`). This becomes `DATABASE_OWNER_URL`, used only for migrations and the seed.
   - **Transaction pooler** (port 6543, user `postgres.<ref>`). You will change the user to `born_app.<ref>` to make the runtime `DATABASE_URL`.
3. Download the **SSL certificate** (Settings → Database → SSL). Its PEM text becomes `PG_SSL_CA`.
4. From your machine (Node 22+):
   ```bash
   npm ci
   ```
   ```bash
   export DATABASE_OWNER_URL='postgresql://postgres:<db-password>@db.<ref>.supabase.co:5432/postgres'
   export DATABASE_URL='postgresql://born_app.<ref>:<NEW 32+ char random password>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'
   export PG_SSL=require PG_SSL_CA="$(cat prod-ca-2021.crt)"
   ```
   ```bash
   npm run db:migrate
   ```
   This creates the `born_app` role (NOBYPASSRLS) with the password from `DATABASE_URL`, then applies `001_schema.sql` and `002_rls.sql`.
5. **Production data:** do **not** run the seed. Create the first admin with this SQL in the Supabase SQL editor, then sign in and change the password at once:
   ```sql
   INSERT INTO users (register_number, full_name, role, password_hash)
   VALUES ('ADM001', 'Programme Coordinator', 'ADMIN', crypt('Temporary#Pass2026', gen_salt('bf', 12)));
   INSERT INTO academic_terms (name, start_date, end_date, is_current) VALUES ('Term 1 2026-27', '2026-06-01', '2026-11-30', true);
   ```
   **Staging/demo only:** `npm run db:seed` (add `-- --reset` to wipe first). It refuses to run when `NODE_ENV=production`.

`withRls` sets only transaction-local settings (`set_config(..., true)`), so the **transaction pooler is safe**. Do not use the session pooler with a large pool size.

## 2. Vercel

1. Push this repo to GitHub, then **Import** it in Vercel (framework preset: Next.js). `vercel.json` already pins `bom1` and the daily cron.
2. **Settings → Environment Variables** (Production; set Preview separately with a staging DB):

| Variable | Value | Required |
|---|---|---|
| `DATABASE_URL` | pooler URL as **`born_app.<ref>`** (never `postgres`) | ✅ |
| `AUTH_SECRET` | `openssl rand -hex 32` | ✅ |
| `CRON_SECRET` | `openssl rand -hex 32`. Vercel Cron sends it as a Bearer token automatically. | ✅ |
| `PG_SSL` | `require` | ✅ for Supabase |
| `PG_SSL_CA` | PEM text of the Supabase CA | ✅ for Supabase |
| `PG_POOL_MAX` | `3`–`5` | optional |
| `ALERT_WEBHOOK_URL` | SMS/WhatsApp/email gateway or automation endpoint | optional; without it alerts are recorded as SKIPPED |
| `ALERT_WEBHOOK_SECRET` | random; verify `X-Born-Signature` = hex HMAC-SHA256 of the raw body | with the URL |
| `SHOW_DEMO_CREDENTIALS` | leave **unset** in production | — |
| `DATABASE_OWNER_URL`, `SEED_PASSWORD` | **do not set** in Vercel | — |

3. Deploy, then check:
   ```bash
   curl -sI https://<app>.vercel.app/login | grep -i -E "content-security|x-frame|strict-transport"
   ```
   ```bash
   curl -s -H "Authorization: Bearer $CRON_SECRET" https://<app>.vercel.app/api/cron/risk-scan
   ```
   The second command should return `{"ok":true,"flagged":…}`.
4. Optional: point a subdomain (e.g. `attendance.<born-domain>`) at the project and link to it from the main site.

## 3. Verify a deployment (staging, seeded)

```bash
SMOKE_BASE_URL=https://<staging>.vercel.app DATABASE_OWNER_URL=... npm run smoke
```

Expect **68 passed, 0 failed**. The suite writes data; reseed afterwards.

## 4. Alert webhook payload

```json
{ "id": 12, "kind": "SHORTAGE_85 | SHORTAGE_75 | ABSENT_14_DAYS", "studentId": "uuid",
  "registerNumber": "BF26SD004", "studentName": "…", "guardianPhone": "+91…",
  "message": "Born Foundation: … attendance is 68.2%, below 75%. Please contact the program coordinator." }
```

Fields beyond these depend on the kind (`batch`, `attendance`, `threshold` for shortages, `streakDays`/`since` for absences). Send `message` as the SMS/WhatsApp text.

A non-2xx response or a timeout (5 s) re-queues the alert. The next run retries it, up to 5 attempts, after which it stays `FAILED`.

## 5. Operations

| Task | How |
|---|---|
| Change the edit window | Admin → Settings (hours). Takes effect immediately, enforced in Postgres. |
| A student or parent forgot their password | Admin → Users → Reset. This revokes all of that user's sessions. |
| Someone leaves | Admin → Users → Deactivate. Their sessions stop working on the next request. |
| New term | Admin → Academics: add the term and mark it current, then enrol students into batches. |
| Audit a change | Admin → Audit (filter by action, actor or entity). |
| Rotate `AUTH_SECRET` | Change it in Vercel and redeploy. Everyone is signed out. |
| Backups | Supabase daily backups (Pro plan for PITR). Attachments are in the database (`claim_attachments`), so they are included. |

## 6. Demo accounts (seeded data only)

Password `BornDemo@2026`. Students `BF26SD001`–`BF26SD020`, faculty `FAC001`–`FAC003`, admin `ADM001`, parents `PAR003` and `PAR004`.

| Account | Scenario |
|---|---|
| BF26SD001 | 96.2%, SAFE, 5 marks |
| BF26SD002 | 85.0% borderline SAFE, can miss 0 |
| BF26SD003 | 78.5%, WARNING, with a PENDING medical claim; approving it lifts effective attendance to ≈89% |
| BF26SD004 | 68.2%, CRITICAL; claims blocked |
| BF26SD005 | absent for 15 straight class days; flagged by the 14-day scan |
| FAC003 | has no substitute permission |
