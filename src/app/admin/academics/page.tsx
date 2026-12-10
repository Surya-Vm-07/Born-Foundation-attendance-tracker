import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { formatDate } from "@/lib/time";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Field, Input, PageHeader, Select, Table, Td, Th, Textarea } from "@/components/ui/primitives";
import { ActionButton, JsonForm } from "@/components/app/json-form";

export const metadata = { title: "Academics" };

export default async function Academics() {
  const s = await requireRole("ADMIN");
  const d = await withRls(s.actor, async (db) => ({
    terms: await db.many<{ id: string; name: string; start_date: string; end_date: string; is_current: boolean }>(
      "SELECT id, name, start_date, end_date, is_current FROM academic_terms ORDER BY start_date DESC",
    ),
    batches: await db.many<{ id: string; name: string; program: string; term: string; students: number }>(
      `SELECT b.id, b.name, b.program, t.name AS term, (SELECT count(*)::int FROM enrollments e WHERE e.batch_id = b.id) AS students
         FROM batches b JOIN academic_terms t ON t.id = b.term_id ORDER BY t.start_date DESC, b.name`,
    ),
    subjects: await db.many<{ id: string; code: string; name: string; batch: string; credits: number; faculty: string | null }>(
      `SELECT s.id, s.code, s.name, b.name AS batch, s.credits, u.full_name AS faculty
         FROM subjects s JOIN batches b ON b.id = s.batch_id LEFT JOIN users u ON u.id = s.faculty_id ORDER BY b.name, s.code`,
    ),
    faculty: await db.many<{ id: string; full_name: string }>("SELECT id, full_name FROM users WHERE role = 'FACULTY' AND is_active ORDER BY full_name"),
  }));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Academic setup" description="Terms, batches, subjects / modules and enrolment." />

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Academic terms</CardTitle>
            <CardDescription>Exactly one term is current. Attendance can only be entered inside a batch&apos;s term dates.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Table>
              <tbody>
                {d.terms.map((t) => (
                  <tr key={t.id}>
                    <Td className="font-medium">{t.name}</Td>
                    <Td className="text-xs">
                      {formatDate(t.start_date)} – {formatDate(t.end_date)}
                    </Td>
                    <Td className="text-right">
                      {t.is_current ? (
                        <span className="rounded-full bg-safe-soft px-2 py-0.5 text-xs font-semibold text-safe">Current</span>
                      ) : (
                        <ActionButton action="/api/admin/academics" json={{ kind: "setCurrentTerm", termId: t.id }} size="sm" variant="outline" confirm={`Make ${t.name} the current term?`}>
                          Set current
                        </ActionButton>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <JsonForm action="/api/admin/academics" extra={{ kind: "term" }} submitLabel="Add term" className="sm:grid-cols-3">
              <Field label="Name" htmlFor="t-name">
                <Input id="t-name" name="name" required placeholder="Summer Term 2027" />
              </Field>
              <Field label="Start" htmlFor="t-start">
                <Input id="t-start" name="startDate" type="date" required />
              </Field>
              <Field label="End" htmlFor="t-end">
                <Input id="t-end" name="endDate" type="date" required />
              </Field>
              <label className="flex items-center gap-2 text-sm sm:col-span-3">
                <input type="checkbox" name="isCurrent" className="size-4" /> Make this the current term
              </label>
            </JsonForm>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Batches / cohorts</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Table>
              <tbody>
                {d.batches.map((b) => (
                  <tr key={b.id}>
                    <Td>
                      <div className="font-medium">{b.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {b.program} · {b.term}
                      </div>
                    </Td>
                    <Td className="text-right text-sm tabular">{b.students} students</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <JsonForm action="/api/admin/academics" extra={{ kind: "batch" }} submitLabel="Add batch" className="sm:grid-cols-3">
              <Field label="Batch name" htmlFor="b-name">
                <Input id="b-name" name="name" required placeholder="Batch B" />
              </Field>
              <Field label="Program" htmlFor="b-prog">
                <Input id="b-prog" name="program" required placeholder="After-school / Skill Development" />
              </Field>
              <Field label="Term" htmlFor="b-term">
                <Select id="b-term" name="termId" required>
                  {d.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </JsonForm>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Subjects / modules</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 px-0 sm:px-0">
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Subject</Th>
                <Th>Batch</Th>
                <Th>Faculty</Th>
                <Th className="text-right">Credits</Th>
              </tr>
            </thead>
            <tbody>
              {d.subjects.map((x) => (
                <tr key={x.id}>
                  <Td className="font-mono text-xs">{x.code}</Td>
                  <Td>{x.name}</Td>
                  <Td className="text-sm">{x.batch}</Td>
                  <Td className="text-sm">{x.faculty ?? "—"}</Td>
                  <Td className="text-right tabular">{x.credits}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="px-4 sm:px-5">
            <JsonForm action="/api/admin/academics" extra={{ kind: "subject" }} submitLabel="Add subject" className="sm:grid-cols-5">
              <Field label="Code" htmlFor="s-code">
                <Input id="s-code" name="code" required placeholder="SD-ART" />
              </Field>
              <Field label="Name" htmlFor="s-name">
                <Input id="s-name" name="name" required />
              </Field>
              <Field label="Batch" htmlFor="s-batch">
                <Select id="s-batch" name="batchId" required>
                  {d.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Faculty" htmlFor="s-fac">
                <Select id="s-fac" name="facultyId" defaultValue="">
                  <option value="">Unassigned</option>
                  {d.faculty.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.full_name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Credits" htmlFor="s-cr">
                <Input id="s-cr" name="credits" type="number" min={0} max={20} defaultValue={2} />
              </Field>
            </JsonForm>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Enrol students</CardTitle>
          <CardDescription>Paste register numbers separated by commas, spaces or new lines.</CardDescription>
        </CardHeader>
        <CardContent>
          <JsonForm action="/api/admin/academics" extra={{ kind: "enroll" }} submitLabel="Enrol" successMessage="Students enrolled." className="sm:grid-cols-[1fr_2fr]">
            <Field label="Batch" htmlFor="e-batch">
              <Select id="e-batch" name="batchId" required>
                {d.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Register numbers" htmlFor="e-regs">
              <Textarea id="e-regs" name="studentRegisterNumbers" data-list="" required className="min-h-16 font-mono uppercase" />
            </Field>
          </JsonForm>
        </CardContent>
      </Card>
    </div>
  );
}
