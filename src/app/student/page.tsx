import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { getStudentReport } from "@/lib/data/student";
import { StudentReportView } from "@/components/app/student-report";

export const metadata = { title: "My attendance" };

export default async function StudentHome() {
  const s = await requireRole("STUDENT");
  // The id comes from the verified session, never from the URL.
  const report = await withRls(s.actor, (db) => getStudentReport(db, s.userId));
  if (!report) notFound();
  return <StudentReportView report={report} logHref="/student/log" />;
}
