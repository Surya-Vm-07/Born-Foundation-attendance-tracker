import { requireRole } from "@/lib/auth/session";
import { AppShell } from "@/components/app/app-shell";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await requireRole("ADMIN", "FACULTY", "STUDENT", "PARENT");
  return <AppShell session={session}>{children}</AppShell>;
}
