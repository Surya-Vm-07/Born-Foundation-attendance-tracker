import { handler, notFound } from "@/lib/api";
import { withRls } from "@/lib/db";
import { getStudentReport } from "@/lib/data/student";
import { attendanceReportPdf } from "@/lib/report-pdf";
import { uuid } from "@/lib/validation";

/**
 * Students: own id only. Parents: linked wards only. Staff: any.
 * Enforced twice — explicit check below, and RLS (an unlinked id returns no row → 404).
 */
export const GET = handler({ roles: ["ADMIN", "FACULTY", "STUDENT", "PARENT"] }, async ({ session, params }) => {
  const id = uuid.parse(params.id);
  if (session.role === "STUDENT" && id !== session.userId) throw notFound("Report not found.");
  const report = await withRls(session.actor, (db) => getStudentReport(db, id));
  if (!report) throw notFound("Report not found.");
  const bytes = await attendanceReportPdf(report);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="attendance-report-${report.profile.registerNumber}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
