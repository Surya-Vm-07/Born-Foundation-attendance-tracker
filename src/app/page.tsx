import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { ROLE_HOME } from "@/lib/auth/token";

export const dynamic = "force-dynamic";

export default async function Root() {
  const s = await getSession();
  redirect(s ? ROLE_HOME[s.role] : "/login");
}
