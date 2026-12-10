-- =====================================================================
-- Born Foundation Attendance — 002: runtime role, grants, Row Level Security
--
-- The Next.js server connects as `born_app` (created by db/migrate.ts), a
-- role that does NOT own the tables and has NO BYPASSRLS. Every request runs
-- inside a transaction that first calls
--     set_config('app.user_id', <uuid from verified JWT>, true)
--     set_config('app.role',    <role  from DB lookup>,   true)
-- (see src/lib/db.ts#withRls). Policies below read those settings, so a
-- forgotten WHERE clause in application code cannot leak another student's
-- rows: the database itself filters them.
-- 'SYSTEM' is used only by server-side jobs (cron risk scan, alert engine).
-- =====================================================================

-- --------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION app_uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.role', true), '')
$$;
CREATE OR REPLACE FUNCTION app_is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(app_role() IN ('ADMIN', 'SYSTEM'), false)
$$;
CREATE OR REPLACE FUNCTION app_is_staff() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(app_role() IN ('ADMIN', 'SYSTEM', 'FACULTY'), false)
$$;
CREATE OR REPLACE FUNCTION app_is_authenticated() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT app_role() IS NOT NULL
$$;

-- SECURITY DEFINER helpers read link tables without recursing through RLS.
CREATE OR REPLACE FUNCTION app_can_see_student(p_student uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE app_role()
    WHEN 'ADMIN'   THEN true
    WHEN 'SYSTEM'  THEN true
    WHEN 'FACULTY' THEN true
    WHEN 'STUDENT' THEN p_student = app_uid()
    WHEN 'PARENT'  THEN EXISTS (SELECT 1 FROM guardian_links g
                                WHERE g.parent_id = app_uid() AND g.student_id = p_student)
    ELSE false
  END
$$;

CREATE OR REPLACE FUNCTION app_can_see_batch(p_batch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_is_staff() OR EXISTS (
    SELECT 1 FROM enrollments e WHERE e.batch_id = p_batch AND app_can_see_student(e.student_id))
$$;

CREATE OR REPLACE FUNCTION app_setting_int(p_key text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT value::integer FROM app_settings WHERE key = p_key
$$;

-- A faculty member may write records of a session only if they conducted it
-- and the admin-configured edit window has not elapsed. Admin: always.
CREATE OR REPLACE FUNCTION app_session_writable(p_session uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_is_admin() OR EXISTS (
    SELECT 1 FROM attendance_sessions s
    WHERE s.id = p_session
      AND app_role() = 'FACULTY'
      AND s.conducted_by_faculty_id = app_uid()
      AND now() <= s.submitted_at + make_interval(hours => coalesce(app_setting_int('attendance_edit_window_hours'), 24)))
$$;

-- Faculty "concerned" with a student = teaches (subject owner or timetabled) in one of the student's batches.
CREATE OR REPLACE FUNCTION app_faculty_teaches_student(p_student uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_role() = 'FACULTY' AND EXISTS (
    SELECT 1 FROM enrollments e
    WHERE e.student_id = p_student AND (
      EXISTS (SELECT 1 FROM subjects s WHERE s.batch_id = e.batch_id AND s.faculty_id = app_uid()) OR
      EXISTS (SELECT 1 FROM timetable_slots t WHERE t.batch_id = e.batch_id AND t.faculty_id = app_uid())))
$$;

CREATE OR REPLACE FUNCTION app_claim_student(p_claim uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT student_id FROM leave_claims WHERE id = p_claim
$$;

-- --------------------------------------------------- auth (definer) API
-- The runtime role cannot SELECT users.password_hash. Login goes through here.
DROP FUNCTION IF EXISTS auth_lookup(text);
CREATE FUNCTION auth_lookup(p_identifier text)
RETURNS TABLE (id uuid, role user_role, full_name text, register_number text, password_hash text, is_active boolean, password_changed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.role, u.full_name, u.register_number, u.password_hash, u.is_active, u.password_changed_at
  FROM users u
  WHERE u.register_number = upper(btrim(p_identifier)) OR lower(u.email) = lower(btrim(p_identifier))
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION auth_recent_failures(p_identifier text, p_ip text, p_minutes integer)
RETURNS TABLE (by_identifier integer, by_ip integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    (SELECT count(*)::int FROM login_attempts
      WHERE identifier = lower(btrim(p_identifier)) AND NOT success
        AND created_at > now() - make_interval(mins => p_minutes)),
    (SELECT count(*)::int FROM login_attempts
      WHERE ip = p_ip AND NOT success
        AND created_at > now() - make_interval(mins => p_minutes))
$$;

CREATE OR REPLACE FUNCTION auth_record_attempt(p_identifier text, p_ip text, p_success boolean)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO login_attempts (identifier, ip, success) VALUES (lower(btrim(p_identifier)), p_ip, p_success);
  DELETE FROM login_attempts WHERE created_at < now() - interval '7 days';
$$;

-- Self-service password change (old password verified by the app via auth_lookup first).
-- Returns the new password version so the caller can re-issue its own session.
DROP FUNCTION IF EXISTS change_own_password(text);
CREATE FUNCTION change_own_password(p_new_hash text) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v timestamptz;
BEGIN
  IF app_uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE users SET password_hash = p_new_hash, password_changed_at = clock_timestamp()
   WHERE id = app_uid() RETURNING password_changed_at INTO v;
  RETURN v;
END $$;

-- Staff directory: names only, safe for every role (teacher names on logs).
CREATE OR REPLACE VIEW staff_directory AS
  SELECT id, full_name, department, role FROM users WHERE role IN ('ADMIN', 'FACULTY');

-- ------------------------------------------------------------------ grants
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO born_app;

-- users: every column except password_hash is readable; writes are admin-only via RLS.
REVOKE ALL ON users FROM born_app;
GRANT SELECT (id, register_number, email, full_name, role, department, phone, guardian_phone,
              can_substitute, is_active, password_changed_at, created_at, updated_at) ON users TO born_app;
GRANT INSERT, UPDATE ON users TO born_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON guardian_links, academic_terms, batches, subjects,
  enrollments, timetable_slots, attendance_sessions, session_co_teachers, attendance_records,
  leave_claims, claim_attachments, app_settings, student_alert_state, notifications, risk_flags
  TO born_app;
-- Audit log is append-only for the application.
GRANT SELECT, INSERT ON audit_logs TO born_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO born_app;
GRANT SELECT ON staff_directory TO born_app;
-- login_attempts: no direct access at all (definer functions only).

GRANT EXECUTE ON FUNCTION app_uid(), app_role(), app_is_admin(), app_is_staff(), app_is_authenticated(),
  app_can_see_student(uuid), app_can_see_batch(uuid), app_setting_int(text), app_session_writable(uuid),
  app_faculty_teaches_student(uuid), app_claim_student(uuid), auth_lookup(text),
  auth_recent_failures(text, text, integer), auth_record_attempt(text, text, boolean),
  change_own_password(text), touch_updated_at(), gen_random_uuid() TO born_app;

-- ---------------------------------------------------------------- enable RLS
ALTER TABLE users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_links       ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_terms       ENABLE ROW LEVEL SECURITY;
ALTER TABLE batches              ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects             ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments          ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable_slots      ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_sessions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_co_teachers  ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records   ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_claims         ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_attachments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings         ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_alert_state  ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications        ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_flags           ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_attempts       ENABLE ROW LEVEL SECURITY;

-- Re-runnable: drop every policy we own before re-creating.
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY %I ON %I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- users
CREATE POLICY users_select ON users FOR SELECT TO born_app
  USING (app_is_staff() OR id = app_uid() OR (role = 'STUDENT' AND app_can_see_student(id)));
CREATE POLICY users_insert ON users FOR INSERT TO born_app WITH CHECK (app_is_admin());
CREATE POLICY users_update ON users FOR UPDATE TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());

-- guardian_links
CREATE POLICY guardian_select ON guardian_links FOR SELECT TO born_app
  USING (app_is_staff() OR parent_id = app_uid() OR student_id = app_uid());
CREATE POLICY guardian_write ON guardian_links FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());

-- reference data: readable by any signed-in user, writable by admin
CREATE POLICY terms_select ON academic_terms FOR SELECT TO born_app USING (app_is_authenticated());
CREATE POLICY terms_write  ON academic_terms FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY batches_select ON batches FOR SELECT TO born_app USING (app_is_staff() OR app_can_see_batch(id));
CREATE POLICY batches_write  ON batches FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY subjects_select ON subjects FOR SELECT TO born_app USING (app_is_staff() OR app_can_see_batch(batch_id));
CREATE POLICY subjects_write  ON subjects FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY slots_select ON timetable_slots FOR SELECT TO born_app USING (app_is_staff() OR app_can_see_batch(batch_id));
CREATE POLICY slots_write  ON timetable_slots FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY enroll_select ON enrollments FOR SELECT TO born_app USING (app_is_staff() OR app_can_see_student(student_id));
CREATE POLICY enroll_write  ON enrollments FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());

-- attendance_sessions
CREATE POLICY sessions_select ON attendance_sessions FOR SELECT TO born_app
  USING (app_is_staff() OR app_can_see_batch(batch_id));
CREATE POLICY sessions_insert ON attendance_sessions FOR INSERT TO born_app
  WITH CHECK (app_is_admin() OR (app_role() = 'FACULTY' AND conducted_by_faculty_id = app_uid()));
CREATE POLICY sessions_update ON attendance_sessions FOR UPDATE TO born_app
  USING (app_session_writable(id)) WITH CHECK (app_is_admin() OR conducted_by_faculty_id = app_uid());
CREATE POLICY sessions_delete ON attendance_sessions FOR DELETE TO born_app USING (app_is_admin());

CREATE POLICY coteach_select ON session_co_teachers FOR SELECT TO born_app USING (app_is_staff());
CREATE POLICY coteach_write  ON session_co_teachers FOR ALL TO born_app
  USING (app_session_writable(session_id)) WITH CHECK (app_session_writable(session_id));

-- attendance_records: students/parents see only their own (ward's) rows.
CREATE POLICY records_select ON attendance_records FOR SELECT TO born_app
  USING (app_is_staff() OR app_can_see_student(student_id));
CREATE POLICY records_insert ON attendance_records FOR INSERT TO born_app
  WITH CHECK (app_session_writable(session_id));
CREATE POLICY records_update ON attendance_records FOR UPDATE TO born_app
  USING (app_session_writable(session_id)) WITH CHECK (app_session_writable(session_id));
CREATE POLICY records_delete ON attendance_records FOR DELETE TO born_app USING (app_is_admin());

-- leave_claims
CREATE POLICY claims_select ON leave_claims FOR SELECT TO born_app
  USING (app_is_staff() OR app_can_see_student(student_id));
CREATE POLICY claims_insert ON leave_claims FOR INSERT TO born_app
  WITH CHECK (app_role() = 'STUDENT' AND student_id = app_uid() AND status = 'PENDING'
              AND faculty_verified_by IS NULL AND decided_by IS NULL);
CREATE POLICY claims_update_faculty ON leave_claims FOR UPDATE TO born_app
  USING (app_faculty_teaches_student(student_id) AND status = 'PENDING')
  WITH CHECK (app_faculty_teaches_student(student_id) AND status = 'FACULTY_VERIFIED'
              AND faculty_verified_by = app_uid() AND decided_by IS NULL);
CREATE POLICY claims_update_admin ON leave_claims FOR UPDATE TO born_app
  USING (app_is_admin()) WITH CHECK (app_is_admin());

CREATE POLICY attach_select ON claim_attachments FOR SELECT TO born_app
  USING (app_is_staff() OR app_can_see_student(app_claim_student(claim_id)));
CREATE POLICY attach_insert ON claim_attachments FOR INSERT TO born_app
  WITH CHECK (app_role() = 'STUDENT' AND app_claim_student(claim_id) = app_uid());

-- audit_logs: append-only; actor must be the caller.
CREATE POLICY audit_insert ON audit_logs FOR INSERT TO born_app
  WITH CHECK (app_is_authenticated() AND (actor_id IS NOT DISTINCT FROM app_uid() OR app_role() = 'SYSTEM'));
CREATE POLICY audit_select ON audit_logs FOR SELECT TO born_app USING (app_is_admin());

CREATE POLICY settings_select ON app_settings FOR SELECT TO born_app USING (app_is_authenticated());
CREATE POLICY settings_write  ON app_settings FOR UPDATE TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());

CREATE POLICY alertstate_all ON student_alert_state FOR ALL TO born_app USING (app_is_staff()) WITH CHECK (app_is_staff());
CREATE POLICY notif_select ON notifications FOR SELECT TO born_app USING (app_is_admin());
CREATE POLICY notif_insert ON notifications FOR INSERT TO born_app WITH CHECK (app_is_staff());
CREATE POLICY notif_update ON notifications FOR UPDATE TO born_app USING (app_is_staff()) WITH CHECK (app_is_staff());
CREATE POLICY risk_select ON risk_flags FOR SELECT TO born_app USING (app_is_staff());
CREATE POLICY risk_write  ON risk_flags FOR ALL TO born_app USING (app_is_admin()) WITH CHECK (app_is_admin());
-- login_attempts: no policy => no row is visible or writable except via definer functions.
