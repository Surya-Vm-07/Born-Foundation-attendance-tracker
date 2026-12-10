-- =====================================================================
-- Born Foundation Attendance — 001: core schema
-- Canonical source of truth for the data model. Applied by db/migrate.ts
-- as the database OWNER (never as the runtime role).
-- Dates are stored as DATE (calendar day in Asia/Kolkata) and instants as
-- TIMESTAMPTZ. The application never converts a DATE through JS Date.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('ADMIN', 'FACULTY', 'STUDENT', 'PARENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE attendance_status AS ENUM ('PRESENT', 'ABSENT', 'LEAVE_APPROVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE entry_mode AS ENUM ('AUTOMATIC', 'MANUAL', 'SUBSTITUTE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE session_type AS ENUM ('FORENOON', 'AFTERNOON');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE claim_type AS ENUM ('MEDICAL', 'CO_CURRICULAR', 'PERSONAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE claim_status AS ENUM ('PENDING', 'FACULTY_VERIFIED', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  register_number  text NOT NULL UNIQUE CHECK (register_number ~ '^[A-Z0-9]{3,20}$'),
  email            text UNIQUE CHECK (email IS NULL OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name        text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  role             user_role NOT NULL,
  department       text,                       -- program / department, used for substitute eligibility
  phone            text CHECK (phone IS NULL OR phone ~ '^\+?[0-9]{10,15}$'),
  guardian_phone   text CHECK (guardian_phone IS NULL OR guardian_phone ~ '^\+?[0-9]{10,15}$'),
  password_hash    text NOT NULL,
  password_changed_at timestamptz NOT NULL DEFAULT now(),  -- sessions issued before this are revoked
  can_substitute   boolean NOT NULL DEFAULT false,  -- admin-managed substitute permission
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_role_idx ON users (role) WHERE is_active;

-- Parent/guardian <-> student link (a guardian may have several wards).
CREATE TABLE IF NOT EXISTS guardian_links (
  parent_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation    text NOT NULL DEFAULT 'Guardian',
  PRIMARY KEY (parent_id, student_id)
);
CREATE INDEX IF NOT EXISTS guardian_links_student_idx ON guardian_links (student_id);

-- ------------------------------------------------------------- academics
CREATE TABLE IF NOT EXISTS academic_terms (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  start_date  date NOT NULL,
  end_date    date NOT NULL,
  is_current  boolean NOT NULL DEFAULT false,
  CHECK (end_date > start_date)
);
-- At most one current term.
CREATE UNIQUE INDEX IF NOT EXISTS academic_terms_one_current ON academic_terms ((true)) WHERE is_current;

CREATE TABLE IF NOT EXISTS batches (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name      text NOT NULL,
  program   text NOT NULL,
  term_id   uuid NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  UNIQUE (term_id, name)
);

CREATE TABLE IF NOT EXISTS subjects (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL CHECK (code ~ '^[A-Z0-9-]{2,16}$'),
  name        text NOT NULL,
  batch_id    uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  credits     smallint NOT NULL DEFAULT 0 CHECK (credits BETWEEN 0 AND 20),
  faculty_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (batch_id, code)
);
CREATE INDEX IF NOT EXISTS subjects_faculty_idx ON subjects (faculty_id);

CREATE TABLE IF NOT EXISTS enrollments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id    uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  UNIQUE (student_id, batch_id)
);
CREATE INDEX IF NOT EXISTS enrollments_batch_idx ON enrollments (batch_id);

-- Monday(1) .. Saturday(6); Periods 1-4 Forenoon, 5-6 Afternoon.
CREATE TABLE IF NOT EXISTS timetable_slots (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id       uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  subject_id     uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  faculty_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  day_of_week    smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
  period_number  smallint NOT NULL CHECK (period_number BETWEEN 1 AND 6),
  session_type   session_type NOT NULL,
  start_time     time NOT NULL,
  end_time       time NOT NULL,
  CHECK (end_time > start_time),
  CHECK ((period_number <= 4 AND session_type = 'FORENOON') OR (period_number >= 5 AND session_type = 'AFTERNOON')),
  UNIQUE (batch_id, day_of_week, period_number)
);
CREATE INDEX IF NOT EXISTS timetable_faculty_day_idx ON timetable_slots (faculty_id, day_of_week);

-- ------------------------------------------------------------ attendance
CREATE TABLE IF NOT EXISTS attendance_sessions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id                 uuid NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  subject_id               uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  conducted_by_faculty_id  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  scheduled_faculty_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  is_substitute            boolean NOT NULL DEFAULT false,
  entry_mode               entry_mode NOT NULL,
  session_date             date NOT NULL,
  period_number            smallint NOT NULL CHECK (period_number BETWEEN 1 AND 6),
  session_type             session_type NOT NULL,
  client_request_id        uuid,                       -- idempotent replay of a double-tapped submit
  submitted_at             timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  -- Spec constraint: one entry per (batch, subject, date, period).
  CONSTRAINT attendance_sessions_unique_entry UNIQUE (batch_id, subject_id, session_date, period_number),
  -- Stricter: a batch cannot be in two classes in the same period.
  CONSTRAINT attendance_sessions_unique_batch_period UNIQUE (batch_id, session_date, period_number),
  CHECK ((period_number <= 4 AND session_type = 'FORENOON') OR (period_number >= 5 AND session_type = 'AFTERNOON')),
  CHECK (is_substitute = (entry_mode = 'SUBSTITUTE'))
);
CREATE INDEX IF NOT EXISTS attendance_sessions_conductor_idx ON attendance_sessions (conducted_by_faculty_id, session_date DESC);
CREATE INDEX IF NOT EXISTS attendance_sessions_batch_date_idx ON attendance_sessions (batch_id, session_date);
CREATE INDEX IF NOT EXISTS attendance_sessions_request_idx ON attendance_sessions (client_request_id) WHERE client_request_id IS NOT NULL;

-- Co-teachers attached to a session (the conductor is in attendance_sessions).
CREATE TABLE IF NOT EXISTS session_co_teachers (
  session_id  uuid NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  faculty_id  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (session_id, faculty_id)
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status      attendance_status NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_id)
);
CREATE INDEX IF NOT EXISTS attendance_records_student_idx ON attendance_records (student_id);

-- ------------------------------------------------------- leave & claims
CREATE TABLE IF NOT EXISTS leave_claims (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_type            claim_type NOT NULL,
  start_date            date NOT NULL,
  end_date              date NOT NULL,
  reason                text NOT NULL CHECK (length(reason) BETWEEN 10 AND 1000),
  attachment_url        text,                    -- internal URL of the stored attachment
  periods_engaged       integer CHECK (periods_engaged IS NULL OR periods_engaged >= 0),
  faculty_verified_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  faculty_verified_at   timestamptz,
  faculty_remarks       text,
  status                claim_status NOT NULL DEFAULT 'PENDING',
  admin_remarks         text,
  decided_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at            timestamptz,
  submitted_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (end_date - start_date <= 60)
);
CREATE INDEX IF NOT EXISTS leave_claims_student_idx ON leave_claims (student_id, start_date);
CREATE INDEX IF NOT EXISTS leave_claims_status_idx ON leave_claims (status);

-- Attachments are kept out of leave_claims so list queries never load blobs.
CREATE TABLE IF NOT EXISTS claim_attachments (
  claim_id    uuid PRIMARY KEY REFERENCES leave_claims(id) ON DELETE CASCADE,
  file_name   text NOT NULL CHECK (file_name ~ '^[A-Za-z0-9._-]{1,100}$'),
  mime_type   text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes  integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  sha256      text NOT NULL,
  data        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------ operations
CREATE TABLE IF NOT EXISTS audit_logs (
  id             bigserial PRIMARY KEY,
  actor_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  action         text NOT NULL,
  entity_type    text NOT NULL,
  entity_id      text,
  metadata_json  jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  key         text PRIMARY KEY,
  value       text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_settings (key, value) VALUES
  ('attendance_edit_window_hours', '24'),
  ('pending_lookback_days', '14')
ON CONFLICT (key) DO NOTHING;

-- Last threshold band each student was in, so alerts fire once per downward crossing.
CREATE TABLE IF NOT EXISTS student_alert_state (
  student_id  uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_band   text NOT NULL CHECK (last_band IN ('SAFE', 'WARNING', 'CRITICAL', 'NO_DATA')),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Outbox of guardian alerts (email/SMS/WhatsApp gateways consume the webhook).
CREATE TABLE IF NOT EXISTS notifications (
  id           bigserial PRIMARY KEY,
  student_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('SHORTAGE_85', 'SHORTAGE_75', 'ABSENT_14_DAYS')),
  payload      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'SKIPPED')),
  attempts     integer NOT NULL DEFAULT 0,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  sent_at      timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_status_idx ON notifications (status, created_at);

-- Persisted result of the background 14-day scan (the dashboard also computes it live).
CREATE TABLE IF NOT EXISTS risk_flags (
  student_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  streak_days    integer NOT NULL,
  since_date     date NOT NULL,
  last_absent    date NOT NULL,
  detected_at    timestamptz NOT NULL DEFAULT now()
);

-- Brute-force protection for /api/auth/login.
CREATE TABLE IF NOT EXISTS login_attempts (
  id          bigserial PRIMARY KEY,
  identifier  text NOT NULL,
  ip          text NOT NULL,
  success     boolean NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_attempts_lookup_idx ON login_attempts (identifier, created_at DESC);
CREATE INDEX IF NOT EXISTS login_attempts_ip_idx ON login_attempts (ip, created_at DESC);

-- Keep updated_at honest.
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS users_touch ON users;
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS sessions_touch ON attendance_sessions;
CREATE TRIGGER sessions_touch BEFORE UPDATE ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS records_touch ON attendance_records;
CREATE TRIGGER records_touch BEFORE UPDATE ON attendance_records FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
