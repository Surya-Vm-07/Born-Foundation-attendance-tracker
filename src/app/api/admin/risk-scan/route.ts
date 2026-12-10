import { handler } from "@/lib/api";
import { runRiskScan } from "@/lib/alerts";

/** "Run scan now" from the admin dashboard (the same job the daily cron runs). */
export const POST = handler({ roles: ["ADMIN"] }, async ({ session }) => {
  return { ok: true, ...(await runRiskScan(session.userId)) };
});
