import { requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/primitives";
import { PendingQueue } from "./pending-queue";

export const metadata = { title: "Pending attendance" };

export default async function PendingPage() {
  const s = await requireRole("FACULTY", "ADMIN");
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Pending attendance"
        description="Timetabled periods that have started but have no attendance yet. Clear these daily — older entries need the coordinator."
      />
      <PendingQueue isAdmin={s.role === "ADMIN"} />
    </div>
  );
}
