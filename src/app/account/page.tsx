import { requireRole } from "@/lib/auth/session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, PageHeader } from "@/components/ui/primitives";
import { JsonForm } from "@/components/app/json-form";

export const metadata = { title: "Account" };

export default async function Account() {
  const s = await requireRole("ADMIN", "FACULTY", "STUDENT", "PARENT");
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Account" description={`${s.name} · ${s.registerNumber} · ${s.role.toLowerCase()}${s.department ? ` · ${s.department}` : ""}`} />
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>At least 10 characters with a letter and a number. Other devices are signed out.</CardDescription>
        </CardHeader>
        <CardContent>
          <JsonForm action="/api/auth/password" submitLabel="Update password" successMessage="Password updated.">
            <Field label="Current password" htmlFor="pw-cur">
              <Input id="pw-cur" name="current" type="password" autoComplete="current-password" required />
            </Field>
            <Field label="New password" htmlFor="pw-new">
              <Input id="pw-new" name="next" type="password" autoComplete="new-password" required minLength={10} />
            </Field>
          </JsonForm>
        </CardContent>
      </Card>
    </div>
  );
}
