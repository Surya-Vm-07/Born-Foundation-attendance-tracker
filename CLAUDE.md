# CLAUDE.md — working rules for this repo

Born Foundation Attendance: a Next.js 16 + Postgres RLS PWA. Read `ARCHITECTURE.md` first. This file holds the rules that are easy to break.

## Commands

```bash
npm run dev                      # local dev server (needs DATABASE_URL, AUTH_SECRET)
npm run db:migrate               # owner URL: creates role born_app, applies db/migrations
npm run db:migrate -- --reapply  # re-run every migration (they are idempotent)
npm run db:seed -- --reset       # wipe + reseed demo data (refused when NODE_ENV=production)
npm run typecheck && npm run lint && npm test
npm run build
npm run smoke                    # 68 end-to-end checks; needs a running server and a fresh seed
```

The smoke suite mutates data. Reseed before every run.

## Non-negotiables

1. **IST only.** Use `src/lib/time.ts` (`istNow`, `addDays`, `dayOfWeek`…). Never call `new Date()` to decide what day it is, and never pass a DATE column through JS `Date`. `pg` type 1082 is parsed as a string on purpose.
2. **Every DB call goes through `withRls(actor, fn)`.** Never query `pool()` directly from a route. The runtime role is `born_app` (NOBYPASSRLS). Running it as the owner would silently disable every policy.
3. **Authorization lives in three places, and all three must agree:** `src/proxy.ts` (area), `handler({ roles })` or `requireRole()` (route/page), and `db/migrations/002_rls.sql` (row). A new table needs `ENABLE ROW LEVEL SECURITY`, a policy for each verb, and an explicit GRANT.
4. **Raw attendance is immutable by claims.** Approving a claim must not UPDATE `attendance_records`. The effective % is computed (`COVERED` in `src/lib/data/aggregate.ts`, `effectiveMark` in `calc.ts`). Keep those two in sync.
5. **No floats for thresholds.** Compare bands as `100*A >= 85*C`. Display with `formatPct` (truncation). 84.96% must never render as 85.0%.
6. **Every attendance or claim mutation writes `audit()` in the same transaction.** `audit_logs` is append-only; do not add an UPDATE or DELETE grant.
7. **Idempotency:** submits carry `clientRequestId`. Inserts use `ON CONFLICT DO NOTHING` and report 409. Never "upsert" attendance.
8. **Validation:** add or change shapes in `src/lib/validation.ts`, using `.strict()` objects. Route handlers parse with Zod before touching the DB.
9. **Mutating API routes** must go through `handler()`, which supplies the CSRF Origin check and error mapping. Add new public endpoints to `PUBLIC_API` in `src/proxy.ts` deliberately.
10. **Secrets:** never commit `.env*` except `.env.example`. `DATABASE_OWNER_URL` must not be set in the Vercel runtime.

## Conventions

- Server Components fetch data. Client components (`"use client"`) call `api()` from `src/lib/fetcher.ts` and use TanStack Query.
- Brand colours are tokens in `src/app/globals.css` (`--brand`, `--accent`…). Status colours (`--safe`, `--warn`, `--critical`) are separate and must stay distinguishable from the brand.
- Mobile first: 44 px minimum tap targets; the bottom nav on phones, the side nav at `lg:`. Dialogs become bottom sheets on small screens.
- Pure logic (`calc.ts`, `leave/rules.ts`) needs unit tests in `tests/`. A behaviour visible over HTTP needs a check in `scripts/smoke.ts`.
- Next 16: use `proxy.ts`, not `middleware.ts`. Route `params` are Promises. `cacheComponents` is intentionally **off**, because all data is per-user and live.

## Where things are

| Need | File |
|---|---|
| Band, marks, predictor, streak | `src/lib/attendance/calc.ts` |
| Claim deadline and eligibility | `src/lib/leave/rules.ts` |
| Submit / edit attendance | `src/lib/attendance/service.ts` |
| Student report data | `src/lib/data/student.ts`, `aggregate.ts` |
| Faculty today / pending / slips | `src/lib/data/faculty.ts` |
| Alerts and 14-day scan | `src/lib/alerts.ts` |
| PDF report | `src/lib/report-pdf.ts` |
| RLS policies | `db/migrations/002_rls.sql` |
