import { handler, notFound } from "@/lib/api";
import { withRls } from "@/lib/db";
import { getStudentReport } from "@/lib/data/student";
import { toCsv } from "@/lib/csv";
import { uuid } from "@/lib/validation";

/** Period-wise log for one student (same access rules as the PDF). */
export const GET = handler({ roles: ["ADMIN", "FACULTY", "STUDENT", "PARENT"] }, async ({ session, params }) => {
  const id = uuid.parse(params.id);
  if (session.role === "STUDENT" && id !== session.userId) throw notFound("Report not found.");
  const r = await withRls(session.actor, (db) => getStudentReport(db, id));
  if (!r) throw notFound("Report not found.");
  const csv = toCsv(
    ["Register No", "Name", "Date", "Period", "Session", "Subject Code", "Subject", "Status", "Raw Status", "Taken By", "Substitute"],
    r.log.map((e) => [
      r.profile.registerNumber,
      r.profile.fullName,
      e.date,
      e.period,
      e.sessionType,
      e.subjectCode,
      e.subjectName,
      e.mark,
      e.raw,
      e.conductedBy ?? "",
      e.isSubstitute ? "yes" : "no",
    ]),
  );
  return new Response("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="attendance-log-${r.profile.registerNumber}.csv"`,
      "cache-control": "private, no-store",
    },
  });
});
