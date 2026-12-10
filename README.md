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

Demo password `BornDemo@2026`: `ADM001`, `FAC001`, `BF26SD001`…`BF26SD020`, `PAR003`.
