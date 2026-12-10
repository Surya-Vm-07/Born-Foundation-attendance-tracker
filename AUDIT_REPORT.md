# AUDIT REPORT — Born Foundation Attendance

Self-audit from three perspectives, done on 10 Dec 2026 (IST) against the production build (`next build` + `next start`) and a freshly seeded database. Every "verified" item below was exercised, not assumed. Anything not tested is marked **Not verified**.

## Evidence

| Check | Command | Result |
|---|---|---|
| Type safety | `npm run typecheck` | 0 errors (strict) |
| Lint | `npm run lint` | 0 problems |
| Unit tests | `npm test` | **40 / 40 pass** (`tests/calc.test.ts`, `tests/rules.test.ts`) |
| Production build | `npm run build` | passes |
| End-to-end HTTP | `npm run smoke` | **68 / 68 pass** (auth, RBAC/IDOR, RLS scope, submit/replay/409, edit window, substitute, claims, risk scan, alerts, revocation, brute force, headers) |
| RLS probe | `psql` as `born_app` with each role context | anonymous sees 0 users; a student sees only their own 107 records and 0 of another student's; `SELECT password_hash` is denied; a student UPDATE of records affects 0 rows; a forged audit actor is rejected by policy |
| Mobile UI | Playwright, Pixel 7 viewport, light and dark | login, student dashboard, blocked-claim screen, take attendance (select → mark → confirm sheet). No console errors. |

Seeded edge cases were reproduced exactly: 96.2% / SAFE / 5 marks · 85.0% / SAFE / can miss 0 · 78.5% / WARNING with a pending claim (89.8% effective once approved) · 68.2% / CRITICAL, claims blocked · 15-day absentee flagged.

---

## Persona 1 — UI/UX lead

**Verdict: ready for a pilot with faculty.** The marking flow fits a classroom on one phone screen.

| # | Finding | Severity | Status |
|---|---|---|---|
| U1 | Buttons were 40 px tall (small buttons 32 px), below the 44 px touch minimum | Medium | **Fixed**: default and icon buttons are 44 px; small buttons become 44 px on coarse pointers; header icons are 44 px |
| U2 | "Recent days" P1–P6 grid is wider than a 412 px phone; P6 is reached by horizontal scroll and the cue is subtle | Low | Open: add an edge fade, or stack FN/AN on narrow screens |
| U3 | Subject-wise table wraps long subject names to 3–4 lines on phones | Low | Open: render as cards below `sm` |
| U4 | Absent marks are a local draft (they survive a refresh), but **Submit needs connectivity**. There is no background-sync queue for rural centres with patchy data. | Medium | Open: queue the submit in IndexedDB and replay it with the existing `clientRequestId` (the server is already idempotent) |
| U5 | Brand colours and logo are placeholders; the Born Foundation site could not be reached from the build environment | Medium | Open: swap the tokens in `globals.css`, `brand.tsx` and `icon.svg` (see HANDOFF §0) |
| U6 | Screen-reader and keyboard pass (axe, VoiceOver/TalkBack) | — | **Not verified.** Semantic roles exist (`tablist`, `aria-pressed`, labelled icon buttons, Radix dialog focus trap), but no assistive-technology run was done |

What works (observed):
- Everyone starts Present, and the live Total/Present/Absent counters update on each tap.
- The confirmation sheet lists **only** absentees, with register numbers.
- Shortage banners tell the student exactly how many classes they need.
- The blocked-claim state explains why and what to do next.
- Bands use colour **and** a text label (Safe / Warning / Ineligible), so they do not rely on colour alone.
- Dark mode is legible.

---

## Persona 2 — Principal engineer

**Verdict: correct and well-tested for a single-centre roll-out. Not load-tested.**

| # | Finding | Severity | Status |
|---|---|---|---|
| E1 | Password-change revocation compared the JWT `iat` (whole seconds) with a 1 s tolerance. A token issued in the same second as the change survived it, which the smoke test caught. | High | **Fixed**: a password-version claim (`pwv` = `password_changed_at` in ms) must match exactly. `change_own_password()` returns the new version, so only the session that made the change is re-issued. |
| E2 | Alert evaluation ran fire-and-forget, so it could be lost when a serverless function froze | Medium | **Fixed**: moved to `after()` |
| E3 | `safeFileName` did not strip diacritics (`é` became `_`). Found by a unit test. | Low | **Fixed** |
| E4 | Three smoke assertions were themselves wrong. Hard-coded percentages ignored the suite's own extra session, and later edit steps marked the 14-day absentee present. | — | **Fixed**: expectations are now derived from the database |
| E5 | Aggregates are computed live per request (no materialised view). The admin dashboard scans every enrolled student's records. | Medium | Open: fine for hundreds of students. **Not load-tested.** Beyond about 5k students × 1 term, add a nightly `student_term_summary` materialised view. |
| E6 | Attachments are stored as `bytea` in Postgres (≤ 2 MiB, split into their own table) | Low | Open: they are backed up with the DB. Move to Supabase Storage with signed URLs at volume. |
| E7 | No CI pipeline. The smoke suite needs a running server and a seeded DB. | Medium | Open: add a GitHub Action with a `postgres:16` service running typecheck, lint, test, build, seed and smoke |
| E8 | Migrations are forward-only and idempotent (`--reapply`); there are no down migrations | Low | Accepted; take a DB snapshot before migrating production |
| E9 | Combined batches are not supported in any entry mode | Low | Documented deviation (ARCHITECTURE §1) |

Design choices that hold up:
- Integer-only band and slab comparisons.
- Truncated display, so 84.96% never reads as 85.0%.
- DATEs never pass through JS `Date`.
- Idempotent submit (`clientRequestId` + unique keys + `ON CONFLICT DO NOTHING`).
- Claims never mutate raw records.
- The edit window is enforced in Postgres, not only in the UI.

---

## Persona 3 — Security reviewer

**Verdict: no critical issues. One least-privilege gap should be closed before onboarding more than one programme.**

| # | Finding | Severity | Status |
|---|---|---|---|
| S1 | **Faculty can read every student's records, claims and guardian phone**, not only students they teach. `app_can_see_student()` returns true for FACULTY, and several policies use `app_is_staff()`. Fine for one small centre where all volunteers teach the whole batch; too broad across departments. | **Medium–High** | Open. Remediation: make the FACULTY branch `app_faculty_teaches_student(p) OR` the student is in a batch of the faculty member's department (for substitutes), and switch the `records/claims/users` SELECT policies from `app_is_staff()` to `app_is_admin() OR app_can_see_student(...)`. Then re-run the smoke and RLS probes. |
| S2 | CSP allows `script-src 'unsafe-inline'`, because Next's inline bootstrap needs it without a nonce | Low | Open. Mitigated by React output escaping and the absence of `dangerouslySetInnerHTML`. Remediation: per-request nonce in `proxy.ts`. |
| S3 | The PDF active-content check is a byte-string scan; markers inside compressed object streams could evade it | Low | Accepted. Files are only ever served as downloads (`Content-Disposition: attachment`, `nosniff`, `CSP: sandbox`), never rendered inline by the app. |
| S4 | No MFA for admin accounts | Medium | Open: add TOTP for the ADMIN role |
| S5 | Personal data of minors (attendance, guardian phone). No retention or erasure routine and no consent record (India **DPDP Act 2023**). | Medium | Open (process): record guardian consent at enrolment, and define a retention period plus a purge job |
| S6 | Revocation on password change was not reliable (same as E1) | High | **Fixed and verified** (smoke: "old session revoked after password change") |

Verified controls:
- **RLS is enforced by the DB:** the runtime role is `NOBYPASSRLS` and not the table owner.
- **IDOR:** a student requesting another student's PDF, CSV or attachment gets 404/403.
- **CSRF:** a foreign `Origin` on a mutating request gets 403.
- **Brute force:** the 6th failure per identifier gets 429.
- **Deactivation** kills live sessions on the next request.
- **Audit log** is append-only (no UPDATE or DELETE grant, actor forced to `app_uid()`).
- **CSV formula injection** is neutralised.
- **Cron** requires a constant-time compared Bearer secret.
- **Headers:** CSP `frame-ancestors 'none'`, XFO DENY, HSTS and nosniff are present; `X-Powered-By` is absent.
- **Uploads** are typed by magic bytes, not by the client-declared MIME type.
- **Logins** compare against a dummy bcrypt hash for unknown users, so response timing does not reveal which accounts exist.

---

## Priority before go-live

1. **S1:** scope faculty reads to their own batches/department (½ day plus re-test).
2. **U5:** apply real brand tokens and logo (1 hour).
3. **E7:** CI running the full verification chain (2 hours).
4. **S4:** admin TOTP (½ day).
5. **U4:** offline submit queue (1 day). Needed only if centres lose data mid-class.
