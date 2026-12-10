import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { claimQueue } from "@/lib/data/claims";
import { PageHeader } from "@/components/ui/primitives";
import { ClaimReviewList } from "@/components/app/claim-review";

export const metadata = { title: "Verify claims" };

export default async function FacultyClaims() {
  const s = await requireRole("FACULTY", "ADMIN");
  const claims = await withRls(s.actor, (db) => claimQueue(db, { statuses: ["PENDING"], onlyMyStudents: s.role === "FACULTY" }));
  return (
    <div>
      <PageHeader
        title="Verify leave & claims"
        description="Confirm how many periods the student actually missed in the claimed range. The coordinator makes the final decision."
      />
      <ClaimReviewList claims={claims} mode="verify" />
    </div>
  );
}
