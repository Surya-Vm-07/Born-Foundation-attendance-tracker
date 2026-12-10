import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runRiskScan } from "@/lib/alerts";

/**
 * Daily background job (vercel.json → crons). Vercel sends
 * `Authorization: Bearer $CRON_SECRET`. Flags 14+ consecutive absent class days
 * and queues/dispatches shortage alerts.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  if (!secret || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const r = await runRiskScan(null);
  return NextResponse.json({ ok: true, ...r });
}
