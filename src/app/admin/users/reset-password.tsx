"use client";
import { useState } from "react";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/primitives";
import { JsonForm } from "@/components/app/json-form";

export function ResetPassword({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          Reset password
        </Button>
      </DialogTrigger>
      <DialogContent title={`Reset password — ${name}`} description="All existing sessions of this user are signed out immediately.">
        <div className="p-4">
          <JsonForm action={`/api/admin/users/${userId}`} method="PATCH" submitLabel="Set new password" successMessage="Password updated.">
            <Field label="New password" htmlFor={`pw-${userId}`} hint="10+ characters, at least one letter and one number.">
              <Input id={`pw-${userId}`} name="newPassword" type="text" required minLength={10} autoComplete="off" />
            </Field>
          </JsonForm>
        </div>
      </DialogContent>
    </Dialog>
  );
}
