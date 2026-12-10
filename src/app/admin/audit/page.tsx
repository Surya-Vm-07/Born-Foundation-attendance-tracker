import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { formatInstant } from "@/lib/time";
import { Card, CardContent, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export const metadata = { title: "Audit log" };

const GROUPS: Record<string, string[] | null> = {
  all: null,
  attendance: ["ATTENDANCE_SUBMIT", "ATTENDANCE_EDIT"],
  claims: ["CLAIM_SUBMIT", "CLAIM_VERIFY", "CLAIM_APPROVE", "CLAIM_REJECT"],
  access: ["AUTH_LOGIN", "AUTH_PASSWORD_CHANGE", "USER_CREATE", "USER_UPDATE", "GUARDIAN_LINK"],
  setup: ["TERM_CREATE", "TERM_SET_CURRENT", "BATCH_CREATE", "SUBJECT_CREATE", "ENROLLMENT_CREATE", "TIMETABLE_UPSERT", "TIMETABLE_DELETE", "SETTINGS_UPDATE", "RISK_SCAN", "SEED"],
};

export default async function Audit({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const s = await requireRole("ADMIN");
  const g = (await searchParams).g ?? "attendance";
  const actions = GROUPS[g] ?? null;
  const rows = await withRls(s.actor, (db) =>
    db.many<{ id: number; action: string; entity_type: string; entity_id: string | null; metadata_json: Record<string, unknown>; created_at: Date; actor: string | null; reg: string | null }>(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata_json, a.created_at, u.full_name AS actor, u.register_number AS reg
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
        WHERE $1::text[] IS NULL OR a.action = ANY($1::text[])
     ORDER BY a.id DESC LIMIT 200`,
      [actions],
    ),
  );
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Audit log" description="Append-only. The application role can insert but never update or delete entries." />
      <nav className="flex gap-2 overflow-x-auto">
        {Object.keys(GROUPS).map((k) => (
          <Link key={k} href={`/admin/audit?g=${k}`} className={cn("rounded-full border px-3 py-1.5 text-sm capitalize", g === k ? "bg-brand text-brand-foreground" : "bg-card")}>
            {k}
          </Link>
        ))}
      </nav>
      <Card>
        <CardContent className="px-0 pt-2 sm:px-0 sm:pt-2">
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Who</Th>
                <Th>Action</Th>
                <Th>Details</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <Td className="whitespace-nowrap text-xs">{formatInstant(r.created_at)}</Td>
                  <Td className="text-xs">
                    {r.actor ?? "system"}
                    {r.reg ? <div className="font-mono text-muted-foreground">{r.reg}</div> : null}
                  </Td>
                  <Td className="text-xs font-semibold">{r.action}</Td>
                  <Td>
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground">
                        {r.entity_type}
                        {r.metadata_json.reason ? ` — “${String(r.metadata_json.reason)}”` : ""}
                      </summary>
                      <pre className="mt-1 max-w-xl overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-[11px]">{JSON.stringify(r.metadata_json, null, 2)}</pre>
                    </details>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
