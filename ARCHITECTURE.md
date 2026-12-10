# Born Foundation Attendance — Architecture

A mobile-first PWA for taking, auditing and reporting class attendance. It runs as a companion app to the Born Foundation website. It is modelled on the workflow of a university ERP attendance module: timetable-driven entry, substitute entry, leave claims and the 85%/75% thresholds. All branding is Born Foundation's.

**Every date and clock decision is made in `Asia/Kolkata` (IST).**

---

## 1. Stack and why

| Layer | Choice | Reason |
|---|---|---|
| Framework | Next.js 16 App Router, React 19, strict TypeScript | Server Components for data pages and route handlers for the API. `src/proxy.ts` is Next 16's replacement for `middleware.ts`. |
| UI | Tailwind 4 with hand-written shadcn-style primitives (`src/components/ui`), Radix Dialog and Lucide | Small bundle, accessible dialog, fully themeable through CSS tokens. |
| Data | **PostgreSQL 16 through `pg`, with plain SQL migrations** | Real Row-Level Security enforced by the database, not by an ORM. No Prisma engine binaries. Runs unchanged on Supabase or Neon. |
| Auth | **Custom JWT (`jose`, HS256) in an httpOnly cookie, `bcryptjs` cost 12** | Students sign in with a Register Number, not an email. Four roles map straight onto RLS session variables. No NextAuth adapter tables. |
| Validation | Zod 4 (`src/lib/validation.ts`) | Shared by the API and the forms. Payloads are strict, so unknown keys are rejected. |
| Client state | TanStack Query 5 | Optimistic claim review and invalidation after a submit. |
| Reports | `pdf-lib` (Attendance-cum-Progress Report) and a hand-rolled CSV writer that blocks formula injection | Pure JS, so it runs in a serverless function with no headless browser. |
| PWA | `app/manifest.ts`, `public/sw.js` | The service worker caches the static shell and the offline page only. Attendance data is never cached. |

### Deviations from the brief, and why

1. **Prisma/NextAuth → `pg` + custom JWT.** The brief allowed either Supabase or Prisma + NextAuth. This build uses plain Postgres plus RLS, which is Supabase-compatible. That lets the database itself refuse cross-student reads and late edits, even if the application has a bug.
2. **A stricter unique key on sessions.** The brief asks for `UNIQUE(batch_id, subject_id, date, period)`, and that constraint exists. A second constraint, `UNIQUE(batch_id, session_date, period_number)`, stops one batch being marked in two subjects in the same period.
3. **Combined batches are not supported** in any mode. Substitute mode explicitly forbids them, as the brief requires.
4. **Deadline for medical/unforeseen leave** is `end_date + 3 calendar days`. "Return" is read as the day after the last day of leave, which gives a 3-day filing window.

---

## 2. Folder structure

```
born-attendance/
├── db/
│   ├── migrations/001_schema.sql   # tables, enums, constraints, triggers
│   ├── migrations/002_rls.sql      # helper fns, auth definer fns, grants, ALL RLS policies
│   ├── migrate.ts                  # creates role born_app, applies migrations (owner URL)
│   └── seed.ts                     # demo dataset with edge cases (refuses in production)
├── scripts/
│   ├── smoke.ts                    # 68-check end-to-end HTTP suite against a running server
│   └── make-icons.mjs              # renders PWA PNG icons from public/icons/icon.svg
├── tests/                          # vitest unit tests (calc + leave rules)
├── public/  sw.js, icons/
└── src/
    ├── proxy.ts                    # layer 1: JWT + role gate per area, API 401s
    ├── app/
    │   ├── login/ offline/ account/
    │   ├── student/   (dashboard, log, claims)
    │   ├── parent/    (read-only linked-student dashboards)
    │   ├── faculty/   (today, take, pending, timetable, slips, slips/[id], claims)
    │   ├── admin/     (dashboard, claims, students, students/[id], users, academics, timetable, settings, audit)
    │   └── api/       (see §5)
    ├── components/ui/              # Button, Card, Input, Select, Dialog (bottom sheet on mobile), Table…
    ├── components/app/             # AppShell, nav, StudentReportView, TimetableGrid, ClaimReview…
    └── lib/
        ├── time.ts                 # IST clock + calendar arithmetic (no JS Date for DATEs)
        ├── attendance/calc.ts      # bands, marks, predictor, effective %, streak (pure, unit-tested)
        ├── attendance/service.ts   # submit / edit / detail with authorization + audit
        ├── leave/rules.ts          # claim deadlines + eligibility (pure, unit-tested)
        ├── data/*.ts               # read models (aggregates, faculty day, pending, claim queue)
        ├── auth/token.ts, session.ts
        ├── db.ts                   # pool + withRls(actor, fn)
        ├── api.ts                  # handler(): CSRF + auth + role + error mapping
        ├── alerts.ts               # shortage alerts, 14-day scan, webhook outbox
        ├── report-pdf.ts, csv.ts, upload.ts, audit.ts, validation.ts
```

---

## 3. Data model

The canonical SQL is in `db/migrations/001_schema.sql`. Read it there; it is not duplicated in full here. Key tables:

| Table | Purpose | Notable constraints |
|---|---|---|
| `users` | All four roles. `register_number` is the login id (e.g. `BF26SD001`, `FAC001`). | `password_hash` has **no SELECT grant** for the runtime role. `password_changed_at` versions sessions. |
| `guardian_links` | Parent ↔ student (many-to-many) | PK(parent_id, student_id) |
| `academic_terms` | Terms. **Exactly one** `is_current`. | partial unique index |
| `batches`, `subjects`, `enrollments` | Cohort structure. A subject belongs to a batch and has an owning faculty member. | |
| `timetable_slots` | Mon(1)–Sat(6) × P1–P6 grid | `UNIQUE(batch_id, day_of_week, period_number)`; P1–4 must be FORENOON, P5–6 AFTERNOON |
| `attendance_sessions` | One row per class actually taken | see below |
| `session_co_teachers` | Extra teachers present in a session | |
| `attendance_records` | One row per student per session: PRESENT / ABSENT / LEAVE_APPROVED | `UNIQUE(session_id, student_id)` |
| `leave_claims` | Student request plus faculty verification plus admin decision | `end_date >= start_date`, at most 60 days |
| `claim_attachments` | Uploaded proof (bytea), split out so list queries never load blobs | MIME allow-list, ≤ 2 MiB, safe file name regex |
| `audit_logs` | Append-only trail | runtime role has SELECT and INSERT only |
| `app_settings` | `attendance_edit_window_hours` (24), `pending_lookback_days` (14) | |
| `student_alert_state`, `notifications`, `risk_flags` | Alert de-duplication, webhook outbox, 14-day flags | |
| `login_attempts` | Brute-force throttling | |

```sql
-- attendance_sessions: the idempotency and edit-window anchor
CONSTRAINT attendance_sessions_unique_entry        UNIQUE (batch_id, subject_id, session_date, period_number),
CONSTRAINT attendance_sessions_unique_batch_period UNIQUE (batch_id, session_date, period_number),
CHECK ((period_number <= 4 AND session_type = 'FORENOON') OR (period_number >= 5 AND session_type = 'AFTERNOON')),
CHECK (is_substitute = (entry_mode = 'SUBSTITUTE'))
-- plus client_request_id uuid: a replayed submit returns the original sessions instead of a 409
```

**Raw records are never rewritten by claims.** An approved claim covers ABSENT rows inside its date range when the figures are calculated (§6). Revoking a claim restores the original numbers exactly.

---

## 4. Security model (three layers)

```
Browser ──► proxy.ts ──► route handler / page ──► withRls(actor) ──► Postgres RLS
            (JWT+area)    (DB re-check of user)     (SET LOCAL app.*)   (row filter)
```

1. **`src/proxy.ts`** verifies the `bf_session` JWT and rejects a role outside its area (`/admin`, `/faculty`, `/student`, `/parent`). API calls get a 401 JSON response; pages are redirected to `/login`.
2. **`getSession()`** runs on every request. It reloads the user row and rejects the session if the user is deactivated, if the role has changed, or if the token's `pwv` differs from `users.password_changed_at`. Revocation is therefore immediate on deactivation and on any password change or reset. `handler()` adds a CSRF check (`Origin` must match `Host` on every mutating method), the role check, and maps errors to HTTP codes: Zod → 400, unique violation → 409, RLS denial → 403.
3. **Postgres RLS.** The app connects as `born_app`, which is `NOBYPASSRLS` and does not own the tables. Every request runs in a transaction after:
   ```sql
   SELECT set_config('app.user_id', $uid, true), set_config('app.role', $role, true),
          set_config('TimeZone', 'Asia/Kolkata', true);
   ```
   `true` means transaction-local, so the settings cannot leak between pooled connections. This is safe behind the Supabase/PgBouncer **transaction** pooler.

### RLS policy summary (`db/migrations/002_rls.sql`)

| Table | SELECT | WRITE |
|---|---|---|
| users | staff: all; others: self, plus a parent's linked students | admin |
| attendance_records | staff; student: own; parent: linked | insert/update only if `app_session_writable(session_id)`; delete: admin |
| attendance_sessions | staff; or batch visible to the caller | insert: admin, or faculty as conductor; update: `app_session_writable` |
| leave_claims | staff; owner; parent | insert: the student, status PENDING; faculty update PENDING→FACULTY_VERIFIED only for students they teach; admin: decide |
| claim_attachments | staff; owner; parent | insert: the owning student |
| audit_logs | admin | insert with `actor_id = app_uid()` (or SYSTEM). **No UPDATE or DELETE grant.** |
| notifications, risk_flags | admin / staff | SYSTEM (cron) and staff |

The edit window is enforced **inside the database**:

```sql
CREATE FUNCTION app_session_writable(p_session uuid) RETURNS boolean ... AS $$
  SELECT app_is_admin() OR EXISTS (
    SELECT 1 FROM attendance_sessions s
    WHERE s.id = p_session AND app_role() = 'FACULTY'
      AND s.conducted_by_faculty_id = app_uid()
      AND now() <= s.submitted_at + make_interval(hours => coalesce(app_setting_int('attendance_edit_window_hours'), 24)))
$$;
```

Login happens before a user is known. It uses `SECURITY DEFINER` functions: `auth_lookup`, `auth_recent_failures` and `auth_record_attempt`. Passwords are compared in the app with bcrypt; an unknown user is still compared against a dummy hash, so response timing does not reveal whether an account exists. Throttling: **5 failures per identifier or 30 per IP in 15 min → 429**.

Other controls:
- Strict CSP, `X-Frame-Options: DENY`, HSTS, COOP, Permissions-Policy, nosniff. `X-Powered-By` is off.
- Uploads: the file type is decided by magic bytes (PDF, PNG or JPEG), not by its declared type. PDFs containing active content (`/JavaScript`, `/JS`, `/Launch`, `/OpenAction`, `/AA`, `/EmbeddedFile`, `/RichMedia`, `/XFA`) are rejected. The file name is rebuilt. Files are served with `Content-Disposition: attachment`, `nosniff` and `CSP: sandbox`.
- CSV export prefixes any cell starting with `= + - @` (or a tab/CR) with `'`.
- The cron endpoint compares `Authorization: Bearer $CRON_SECRET` with `timingSafeEqual`.

---

## 5. API routes

All routes return JSON unless noted. Every mutating route requires a same-origin `Origin` header.

| Route | Method | Roles | Purpose |
|---|---|---|---|
| `/api/auth/login` | POST | public | Register number + password → `bf_session` cookie (10 h) |
| `/api/auth/logout` | POST | public | Clears the cookie |
| `/api/auth/password` | POST | all | Change own password. Revokes every other session and re-issues this one. |
| `/api/attendance/auto` | GET | faculty, admin | Today's IST slots for the caller, with `open` (10 min before start) and `SUBMITTED` state |
| `/api/attendance/options` | GET | faculty, admin | Batches, subjects and periods allowed in Manual mode |
| `/api/attendance/substitute` | GET | faculty, admin | Same-department classes the caller may cover (requires `can_substitute`) |
| `/api/attendance/roster` | GET | faculty, admin | Enrolled students for a batch, plus a draft key |
| `/api/attendance/pending` | GET | faculty, admin | Timetabled periods with no session in the last N working days |
| `/api/attendance/sessions` | POST | faculty, admin | Submit. Body: `{mode, date, batchId, subjectId, periods[], absentStudentIds[], coTeacherIds[], substituteForSlotId?, clientRequestId}`. 409 on a duplicate; a replay is detected by `clientRequestId`. |
| `/api/attendance/sessions/[id]` | GET, PATCH | faculty, admin | Attendance slip; edit absentees with a mandatory reason. Returns 403 `LOCKED` after the window. |
| `/api/claims` | POST multipart | student | File a claim with an optional proof file |
| `/api/claims/[id]/attachment` | GET | all (RLS-scoped) | Download proof |
| `/api/claims/[id]/verify` | POST | faculty, admin | Confirm the periods engaged → `FACULTY_VERIFIED` |
| `/api/claims/[id]/decide` | POST | admin | `APPROVE` / `REJECT` (409 unless already verified) |
| `/api/reports/student/[id]/pdf` | GET | all (RLS-scoped) | Attendance-cum-Progress Report (PDF) |
| `/api/reports/student/[id]/csv` | GET | all (RLS-scoped) | Period-wise log |
| `/api/reports/batch/[id]/csv` | GET | faculty, admin | Batch summary |
| `/api/admin/users`, `/users/[id]` | POST, PATCH | admin | Create, update, deactivate, reset password |
| `/api/admin/guardian-links` | POST | admin | Link or unlink parent ↔ student |
| `/api/admin/academics` | POST | admin | Term, batch, subject and enrollment CRUD (discriminated by `kind`) |
| `/api/admin/timetable` | PUT, DELETE | admin | Upsert or delete a slot |
| `/api/admin/settings` | PUT | admin | Edit window and pending look-back |
| `/api/admin/risk-scan` | POST | admin | Run the 14-day scan now |
| `/api/cron/risk-scan` | GET | `Bearer CRON_SECRET` | Daily at 20:00 IST (`vercel.json`) |

---

## 6. Formulas (`src/lib/attendance/calc.ts`)

Let **C** = classes conducted, **P** = present, **L** = approved leave. A record counts towards L if it is `LEAVE_APPROVED`, or if it is `ABSENT` on a date covered by an `APPROVED` claim.

| Quantity | Formula |
|---|---|
| Physical % | `P / C` |
| **Effective %** | `(P + L) / C`. Used for the band, the marks and the predictor. |
| Displayed % | truncated, not rounded, to 1 decimal: `floor(1000·A / C) / 10`. 84.96% shows as 84.9%, never "85.0%". |
| Band | integer comparisons, no floats: **SAFE** if `100·A ≥ 85·C`; **WARNING** if `100·A ≥ 75·C`; else **CRITICAL** |
| Marks (5) | 95–100 → 5, 90–94 → 4, 85–89 → 3, 80–84 → 2, 76–79 → 1, < 76 → 0. Slab test is exact: `100·A ≥ min·C`. |
| Classes needed for 85% | `ceil((85·C − 100·A) / 15)`, the smallest n with `(A+n)/(C+n) ≥ 0.85` |
| Classes you can miss | `floor((100·A − 85·C) / 85)`, the largest n with `A/(C+n) ≥ 0.85` |
| Claim eligibility | **physical** % ≥ 75 (an approved claim cannot be used to become eligible for another) |
| Claim deadline | MEDICAL / PERSONAL: `end_date + 3 days`; CO_CURRICULAR: `end_date + 10 working days` (Mon–Sat) |
| 14-day flag | trailing run of class days on which **every** record is uncovered ABSENT, ≥ 14 |

Shortage alerts fire on a **downward band crossing** only (SAFE → WARNING → CRITICAL), tracked in `student_alert_state`. This avoids sending a guardian an SMS every day.

---

## 7. Attendance entry flows

- **Automatic:** `facultyDay()` joins today's IST weekday slots, including those where the caller is a co-teacher. A period opens 10 minutes before it starts; P1–4 are FN and P5–6 are AN. Several consecutive periods of the same class can be submitted together.
- **Manual:** any past or present working date within the term. The caller must own the subject or be timetabled for that batch, subject and period. Used for extra or remedial classes.
- **Substitute:** requires `can_substitute`. The class must be in the caller's department, single batch, one period. Records go against the **original** subject, and `scheduled_faculty_id` is the absent teacher.
- **Marking:** everyone starts PRESENT; a tap toggles ABSENT. The draft is kept in `localStorage`, so a refresh or a dropped connection does not lose marks. The confirmation sheet lists only the absentees. Submit is one transaction (`INSERT … ON CONFLICT DO NOTHING`) and writes an audit row.
- **Edit:** the conductor may edit within the window, and must give a reason. The admin may always edit. Each edit's before and after values are recorded in `audit_logs`.

---

## 8. Background work

`after()` (Next.js) runs `evaluateShortageAlerts` once a submit, edit or claim decision has responded. On serverless this still completes after the response is sent. A daily cron runs the 14-day scan and redelivers any queued alerts. Delivery: a JSON POST to `ALERT_WEBHOOK_URL`, signed with `X-Born-Signature: <hex HMAC-SHA256(ALERT_WEBHOOK_SECRET, raw body)>`.
