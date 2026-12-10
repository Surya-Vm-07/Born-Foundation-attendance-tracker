import Link from "next/link";
import { Download } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { studentAggregates } from "@/lib/data/aggregate";
import type { Band } from "@/lib/attendance/calc";
import { Card, CardContent, PageHeader, Table, Td, Th, Input } from "@/components/ui/primitives";
import { BandBadge } from "@/components/app/status";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata = { title: "Students" };

const FILTERS: { key: Band | "ALL"; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "CRITICAL", label: "Below 75%" },
  { key: "WARNING", label: "75–84.9%" },
  { key: "SAFE", label: "85%+" },
];

export default async function AdminStudents({ searchParams }: { searchParams: Promise<{ band?: string; q?: string }> }) {
  const s = await requireRole("ADMIN");
  const sp = await searchParams;
  const all = await withRls(s.actor, (db) => studentAggregates(db));
  const band = FILTERS.find((f) => f.key === sp.band)?.key ?? "ALL";
  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = all.filter(
    (a) => (band === "ALL" || a.summary.band === band) && (!q || a.fullName.toLowerCase().includes(q) || a.registerNumber.toLowerCase().includes(q)),
  );
  const batches = [...new Map(all.map((a) => [a.batchId, a.batchName])).entries()];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Students"
        description="Effective attendance (including approved leave) for the current term."
        actions={batches.map(([id, name]) => (
          <a key={id} href={`/api/reports/batch/${id}/csv`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Download /> {name} register (CSV)
          </a>
        ))}
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <nav className="flex gap-2 overflow-x-auto" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/admin/students?band=${f.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={cn("whitespace-nowrap rounded-full border px-3 py-1.5 text-sm", band === f.key ? "bg-brand text-brand-foreground" : "bg-card")}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        <form method="get" className="sm:ml-auto sm:w-72">
          <input type="hidden" name="band" value={band} />
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search name or register no." aria-label="Search students" />
        </form>
      </div>
      <Card>
        <CardContent className="px-0 pt-2 sm:px-0 sm:pt-2">
          <Table>
            <thead>
              <tr>
                <Th>Register no.</Th>
                <Th>Name</Th>
                <Th className="hidden md:table-cell">Batch</Th>
                <Th className="text-right">P / L / C</Th>
                <Th className="text-right">Effective</Th>
                <Th>Status</Th>
                <Th className="text-right">Marks</Th>
              </tr>
            </thead>
            <tbody className="tabular">
              {rows.map((a) => (
                <tr key={a.studentId} className="hover:bg-muted/50">
                  <Td className="font-mono text-xs">{a.registerNumber}</Td>
                  <Td>
                    <Link href={`/admin/students/${a.studentId}`} className="font-medium text-brand-accent underline-offset-2 hover:underline">
                      {a.fullName}
                    </Link>
                  </Td>
                  <Td className="hidden md:table-cell">{a.batchName}</Td>
                  <Td className="text-right text-xs">
                    {a.summary.counts.present} / {a.summary.counts.leave} / {a.summary.counts.conducted}
                  </Td>
                  <Td className="text-right font-semibold">{a.summary.effectivePct}</Td>
                  <Td>
                    <BandBadge band={a.summary.band} short />
                  </Td>
                  <Td className="text-right font-semibold">{a.summary.marks}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
