import { requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/primitives";
import { isISODate } from "@/lib/time";
import { TakeAttendance, type Prefill } from "./take-attendance";

export const metadata = { title: "Take attendance" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function TakePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("FACULTY", "ADMIN");
  const sp = await searchParams;
  const mode = sp.mode === "manual" ? "MANUAL" : sp.mode === "substitute" ? "SUBSTITUTE" : sp.mode === "auto" ? "AUTOMATIC" : undefined;
  const prefill: Prefill = {
    mode,
    date: sp.date && isISODate(sp.date) ? sp.date : undefined,
    batchId: sp.batch && UUID.test(sp.batch) ? sp.batch : undefined,
    subjectId: sp.subject && UUID.test(sp.subject) ? sp.subject : undefined,
    period: sp.period && /^[1-6]$/.test(sp.period) ? Number(sp.period) : undefined,
  };
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Take attendance" />
      <TakeAttendance prefill={prefill} />
    </div>
  );
}
