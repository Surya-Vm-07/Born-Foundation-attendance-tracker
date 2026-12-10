# Born Foundation Attendance

Mobile-first attendance PWA for Born Foundation: faculty tap-to-mark entry (automatic, manual and substitute modes), student and parent dashboards with 85%/75% bands and marks, a leave/claim workflow, PDF/CSV reports, and Postgres Row-Level Security.

| Doc | What |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Stack, schema, RLS, API routes, formulas |
| [HANDOFF.md](HANDOFF.md) | Deploy to Vercel + Supabase, env vars, brand swap, operations |
| [AUDIT_REPORT.md](AUDIT_REPORT.md) | UI/UX, engineering and security self-audit, with open items |
| [CLAUDE.md](CLAUDE.md) | Rules for anyone (human or agent) changing the code |

## Local quick start

```bash
cp .env.example .env         # fill DATABASE_URL (born_app), DATABASE_OWNER_URL, AUTH_SECRET, CRON_SECRET
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

App runs on **http://localhost:5050** (`npm run dev` / `npm start`).

### macOS notes

- Postgres via Homebrew: `brew install postgresql@16 && brew services start postgresql@16`. It is keg-only, so add `/opt/homebrew/opt/postgresql@16/bin` to `PATH`. The superuser is **your Mac username with no password**, so `DATABASE_OWNER_URL=postgres://<mac-user>@localhost:5432/born_attendance`.
- The app uses port **5050**, which avoids 3000 (common dev servers) and 5000 (AirPlay Receiver). If 5050 is also busy: `npx next dev -p <free port>`, and set `SMOKE_BASE_URL` to match.
- `npm ci` failing with `ECONNRESET` is a network drop: rerun it (`npm ci --fetch-retries=5`). The `ERESOLVE overriding peer dependency` lines are warnings only.

Demo password `BornDemo@2026`: `ADM001`, `FAC001`, `BF26SD001`…`BF26SD020`, `PAR003`.
