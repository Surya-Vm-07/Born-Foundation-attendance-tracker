import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { claimQueue } from "@/lib/data/claims";
import { PageHeader, Card, CardContent, CardHeader, CardTitle, Table, Th, Td } from "@/components/ui/primitives";
import { ClaimReviewList } from "@/components/app/claim-review";
import { ClaimStatusBadge } from "@/components/app/status";
import { CLAIM_LABEL } from "@/lib/leave/rules";
import { formatDate } from "@/lib/time";
import { cn } from "@/lib/utils";

export const metadata = { title: "Claims" };

const TABS = [
  { key: "decide", label: "Awaiting decision" },
  { key: "faculty", label: "Awaiting faculty" },
  { key: "history", label: "Decided" },
] as const;

export default async function AdminClaims({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const s = await requireRole("ADMIN");
  const tab = (await searchParams).tab ?? "decide";
  const claims = await withRls(s.actor, (db) =>
    claimQueue(db, {
      statuses: tab === "faculty" ? ["PENDING"] : tab === "history" ? ["APPROVED", "REJECTED"] : ["FACULTY_VERIFIED"],
      limit: tab === "history" ? 100 : 200,
    }),
  );
  return (
    <div>
      <PageHeader title="Leave & claim approvals" description="Approval recalculates effective attendance immediately; the original class records stay unchanged for audit." />
      <nav className="mb-4 flex gap-2 overflow-x-auto" aria-label="Claim queues">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/claims?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn("whitespace-nowrap rounded-full border px-3 py-1.5 text-sm", tab === t.key ? "bg-brand text-brand-foreground" : "bg-card")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "history" ? (
        <Card>
          <CardHeader>
            <CardTitle>Recent decisions</CardTitle>
          </CardHeader>
          <CardContent className="px-0 sm:px-0">
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Type</Th>
                  <Th>Dates</Th>
                  <Th>Status</Th>
                  <Th>Remarks</Th>
                </tr>
              </thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.id}>
                    <Td>
                      {c.studentName}
                      <div className="font-mono text-xs text-muted-foreground">{c.registerNumber}</div>
                    </Td>
                    <Td>{CLAIM_LABEL[c.claimType]}</Td>
                    <Td className="whitespace-nowrap">
                      {formatDate(c.startDate)} – {formatDate(c.endDate)}
                    </Td>
                    <Td>
                      <ClaimStatusBadge status={c.status} />
                    </Td>
                    <Td className="max-w-xs text-xs text-muted-foreground">{c.adminRemarks}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        <ClaimReviewList claims={claims} mode={tab === "faculty" ? "verify" : "decide"} />
      )}
    </div>
  );
}
