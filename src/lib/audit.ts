import "server-only";
import type { Db } from "@/lib/db";

export type AuditAction =
  | "AUTH_LOGIN"
  | "AUTH_PASSWORD_CHANGE"
  | "ATTENDANCE_SUBMIT"
  | "ATTENDANCE_EDIT"
  | "CLAIM_SUBMIT"
  | "CLAIM_VERIFY"
  | "CLAIM_APPROVE"
  | "CLAIM_REJECT"
  | "USER_CREATE"
  | "USER_UPDATE"
  | "GUARDIAN_LINK"
  | "TERM_CREATE"
  | "TERM_SET_CURRENT"
  | "BATCH_CREATE"
  | "SUBJECT_CREATE"
  | "ENROLLMENT_CREATE"
  | "TIMETABLE_UPSERT"
  | "TIMETABLE_DELETE"
  | "SETTINGS_UPDATE"
  | "RISK_SCAN";

/** Append-only audit trail. Runs inside the caller's transaction: if the change rolls back, so does the log. */
export async function audit(
  db: Db,
  actorId: string | null,
  action: AuditAction,
  entityType: string,
  entityId: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await db.exec(
    "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata_json) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [actorId, action, entityType, entityId, JSON.stringify(metadata)],
  );
}
