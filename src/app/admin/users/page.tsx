import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { withRls, type Role } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Field, Input, PageHeader, Select, Table, Td, Th } from "@/components/ui/primitives";
import { ActionButton, JsonForm } from "@/components/app/json-form";
import { ResetPassword } from "./reset-password";
import { cn } from "@/lib/utils";

export const metadata = { title: "Users" };

const ROLES: Role[] = ["STUDENT", "FACULTY", "PARENT", "ADMIN"];

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const s = await requireRole("ADMIN");
  const wanted = (await searchParams).role;
  const role: Role = ROLES.find((r) => r === wanted) ?? "FACULTY";
  const d = await withRls(s.actor, async (db) => ({
    users: await db.many<{
      id: string;
      register_number: string;
      full_name: string;
      email: string | null;
      phone: string | null;
      department: string | null;
      can_substitute: boolean;
      is_active: boolean;
      wards: string | null;
    }>(
      `SELECT u.id, u.register_number, u.full_name, u.email, u.phone, u.department, u.can_substitute, u.is_active,
              (SELECT string_agg(st.register_number, ', ') FROM guardian_links g JOIN users st ON st.id = g.student_id WHERE g.parent_id = u.id) AS wards
         FROM users u WHERE u.role = $1 ORDER BY u.register_number`,
      [role],
    ),
    batches: await db.many<{ id: string; name: string }>(
      "SELECT b.id, b.name FROM batches b JOIN academic_terms t ON t.id = b.term_id ORDER BY t.is_current DESC, b.name",
    ),
    parents: await db.many<{ id: string; label: string }>("SELECT id, full_name || ' (' || register_number || ')' AS label FROM users WHERE role = 'PARENT' ORDER BY full_name"),
  }));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Users & access" description="Accounts, roles, substitute permission and guardian links." />
      <nav className="flex gap-2 overflow-x-auto" aria-label="Role">
        {ROLES.map((r) => (
          <Link key={r} href={`/admin/users?role=${r}`} className={cn("rounded-full border px-3 py-1.5 text-sm", r === role ? "bg-brand text-brand-foreground" : "bg-card")}>
            {r.charAt(0) + r.slice(1).toLowerCase()}
          </Link>
        ))}
      </nav>

      <Card>
        <CardContent className="px-0 pt-2 sm:px-0 sm:pt-2">
          <Table>
            <thead>
              <tr>
                <Th>ID</Th>
                <Th>Name</Th>
                <Th className="hidden md:table-cell">{role === "PARENT" ? "Wards" : "Department / contact"}</Th>
                <Th>Access</Th>
              </tr>
            </thead>
            <tbody>
              {d.users.map((u) => (
                <tr key={u.id} className={u.is_active ? undefined : "opacity-60"}>
                  <Td className="font-mono text-xs">{u.register_number}</Td>
                  <Td>
                    <div className="font-medium">{u.full_name}</div>
                    <div className="text-xs text-muted-foreground">{u.email ?? u.phone ?? ""}</div>
                  </Td>
                  <Td className="hidden text-xs md:table-cell">{role === "PARENT" ? (u.wards ?? "—") : (u.department ?? "—")}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      <ActionButton
                        action={`/api/admin/users/${u.id}`}
                        method="PATCH"
                        json={{ isActive: !u.is_active }}
                        size="sm"
                        variant={u.is_active ? "outline" : "default"}
                        confirm={u.is_active ? `Deactivate ${u.full_name}? They will be signed out immediately.` : undefined}
                        disabled={u.id === s.userId}
                      >
                        {u.is_active ? "Deactivate" : "Activate"}
                      </ActionButton>
                      {role === "FACULTY" ? (
                        <ActionButton action={`/api/admin/users/${u.id}`} method="PATCH" json={{ canSubstitute: !u.can_substitute }} size="sm" variant={u.can_substitute ? "secondary" : "outline"}>
                          Substitute: {u.can_substitute ? "on" : "off"}
                        </ActionButton>
                      ) : null}
                      <ResetPassword userId={u.id} name={u.full_name} />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Create account</CardTitle>
            <CardDescription>Initial password: 10+ characters with a letter and a number. Share it privately; users can change it under Account.</CardDescription>
          </CardHeader>
          <CardContent>
            <JsonForm action="/api/admin/users" submitLabel="Create account" successMessage="Account created." className="sm:grid-cols-2">
              <Field label="Role" htmlFor="u-role">
                <Select id="u-role" name="role" defaultValue={role}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Register no. / staff ID" htmlFor="u-reg">
                <Input id="u-reg" name="registerNumber" required pattern="[A-Za-z0-9]{3,20}" autoCapitalize="characters" />
              </Field>
              <Field label="Full name" htmlFor="u-name">
                <Input id="u-name" name="fullName" required />
              </Field>
              <Field label="Email" htmlFor="u-email">
                <Input id="u-email" name="email" type="email" />
              </Field>
              <Field label="Phone" htmlFor="u-phone">
                <Input id="u-phone" name="phone" inputMode="tel" />
              </Field>
              <Field label="Guardian phone (students)" htmlFor="u-gphone">
                <Input id="u-gphone" name="guardianPhone" inputMode="tel" />
              </Field>
              <Field label="Department / program" htmlFor="u-dept">
                <Input id="u-dept" name="department" placeholder="e.g. Skill Development" />
              </Field>
              <Field label="Batch (students)" htmlFor="u-batch">
                <Select id="u-batch" name="batchId" defaultValue="">
                  <option value="">—</option>
                  {d.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Initial password" htmlFor="u-pw">
                <Input id="u-pw" name="password" type="text" required minLength={10} autoComplete="off" />
              </Field>
              <label className="flex items-center gap-2 text-sm sm:mt-7">
                <input type="checkbox" name="canSubstitute" className="size-4" /> Can take substitute classes (faculty)
              </label>
            </JsonForm>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Link guardian to student</CardTitle>
            <CardDescription>Guardians can only ever see students linked here.</CardDescription>
          </CardHeader>
          <CardContent>
            <JsonForm action="/api/admin/guardian-links" submitLabel="Link" successMessage="Guardian linked.">
              <Field label="Guardian account" htmlFor="g-parent">
                <Select id="g-parent" name="parentId" required defaultValue="">
                  <option value="" disabled>
                    Select guardian
                  </option>
                  {d.parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Student register number" htmlFor="g-reg">
                <Input id="g-reg" name="studentRegisterNumber" required autoCapitalize="characters" />
              </Field>
              <Field label="Relation" htmlFor="g-rel">
                <Input id="g-rel" name="relation" placeholder="Mother / Father / Guardian" />
              </Field>
            </JsonForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
