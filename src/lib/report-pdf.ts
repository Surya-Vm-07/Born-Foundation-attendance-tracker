import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { StudentReport } from "@/lib/data/student";
import { formatDate, formatInstant, istNow } from "@/lib/time";
import { MARK_SLABS, SAFE_PCT, MIN_PCT, type Band } from "@/lib/attendance/calc";
import { CLAIM_LABEL } from "@/lib/leave/rules";

const BRAND = rgb(0x1e / 255, 0x3a / 255, 0x8a / 255);
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.35, 0.4, 0.47);
const LINE = rgb(0.85, 0.87, 0.9);
const BAND_COLOR: Record<Band, ReturnType<typeof rgb>> = {
  SAFE: rgb(0.09, 0.4, 0.2),
  WARNING: rgb(0.57, 0.25, 0.05),
  CRITICAL: rgb(0.6, 0.11, 0.11),
  NO_DATA: MUTED,
};
const BAND_LABEL: Record<Band, string> = { SAFE: "SAFE", WARNING: "CONDONATION ZONE", CRITICAL: "INELIGIBLE (SHORTAGE)", NO_DATA: "NO DATA" };

/** pdf-lib standard fonts are WinAnsi only; replace anything else so generation never throws. */
const safe = (s: string) => s.replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

/** KnowledgePro-style "Attendance-cum-Progress Report" (A4, printable). */
export async function attendanceReportPdf(r: StudentReport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Attendance-cum-Progress Report - ${r.profile.registerNumber}`);
  pdf.setAuthor("Born Foundation");
  pdf.setCreator("Born Foundation Attendance");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28;
  const H = 841.89;
  const M = 40;
  let page = pdf.addPage([W, H]);
  let y = H - M;

  const text = (p: PDFPage, s: string, x: number, yy: number, size = 10, f: PDFFont = font, color = INK) =>
    p.drawText(safe(s), { x, y: yy, size, font: f, color });
  const right = (p: PDFPage, s: string, xr: number, yy: number, size = 10, f: PDFFont = font, color = INK) =>
    p.drawText(safe(s), { x: xr - f.widthOfTextAtSize(safe(s), size), y: yy, size, font: f, color });
  const ensure = (need: number) => {
    if (y - need < M + 30) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
  };

  // Header band
  page.drawRectangle({ x: 0, y: H - 86, width: W, height: 86, color: BRAND });
  text(page, "BORN FOUNDATION", M, H - 40, 16, bold, rgb(1, 1, 1));
  text(page, "Attendance-cum-Progress Report", M, H - 60, 12, font, rgb(1, 1, 1));
  right(page, r.profile.termName ?? "", W - M, H - 40, 10, bold, rgb(1, 1, 1));
  right(page, `Generated ${formatInstant(new Date())}`, W - M, H - 60, 9, font, rgb(1, 1, 1));
  y = H - 110;

  // Student block
  const rows: [string, string][] = [
    ["Student", r.profile.fullName],
    ["Register No.", r.profile.registerNumber],
    ["Batch / Program", [r.profile.batchName, r.profile.program].filter(Boolean).join(" - ")],
    ["Term", r.profile.termStart && r.profile.termEnd ? `${formatDate(r.profile.termStart)} to ${formatDate(r.profile.termEnd)}` : "-"],
  ];
  for (const [k, v] of rows) {
    text(page, k, M, y, 9, font, MUTED);
    text(page, v, M + 110, y, 10, bold);
    y -= 16;
  }
  y -= 6;

  // Summary boxes
  const o = r.overall;
  const boxes: [string, string, ReturnType<typeof rgb>][] = [
    ["Effective attendance", o.effectivePct, BAND_COLOR[o.band]],
    ["Physical attendance", o.actualPct, INK],
    ["Attendance marks", `${o.marks} / 5`, INK],
    ["Status", BAND_LABEL[o.band], BAND_COLOR[o.band]],
  ];
  const bw = (W - 2 * M - 3 * 8) / 4;
  boxes.forEach(([label, val, color], i) => {
    const x = M + i * (bw + 8);
    page.drawRectangle({ x, y: y - 46, width: bw, height: 50, borderColor: LINE, borderWidth: 1 });
    text(page, label, x + 8, y - 10, 8, font, MUTED);
    text(page, val, x + 8, y - 32, val.length > 12 ? 9 : 16, bold, color);
  });
  y -= 64;
  const c = o.counts;
  text(
    page,
    `Periods conducted ${c.conducted} | Present ${c.present} | Absent ${c.absent} | Approved leave ${c.leave}. ` +
      (o.needed > 0 ? `Needs ${o.needed} consecutive classes to reach ${SAFE_PCT}%.` : `Can miss ${o.canMiss} classes and stay at or above ${SAFE_PCT}%.`),
    M,
    y,
    9,
    font,
    MUTED,
  );
  y -= 24;

  // Subject table
  text(page, "Subject-wise attendance", M, y, 11, bold);
  y -= 16;
  const cols = [M, M + 64, M + 250, M + 310, M + 360, M + 405, M + 450];
  const heads = ["Code", "Subject", "Held", "Attd.", "Leave", "Eff. %", "Marks"];
  page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 16, color: rgb(0.93, 0.95, 0.98) });
  heads.forEach((h, i) => text(page, h, cols[i] + 2, y, 8, bold, MUTED));
  y -= 16;
  for (const s of r.subjects) {
    ensure(16);
    const sc = s.summary.counts;
    text(page, s.code, cols[0] + 2, y, 9);
    text(page, s.name.length > 34 ? `${s.name.slice(0, 33)}...` : s.name, cols[1] + 2, y, 9);
    text(page, String(sc.conducted), cols[2] + 2, y, 9);
    text(page, String(sc.present), cols[3] + 2, y, 9);
    text(page, String(sc.leave), cols[4] + 2, y, 9);
    text(page, s.summary.effectivePct, cols[5] + 2, y, 9, bold, BAND_COLOR[s.summary.band]);
    text(page, String(s.summary.marks), cols[6] + 2, y, 9);
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.5, color: LINE });
    y -= 16;
  }
  y -= 10;

  // Monthly summary
  const months = new Map<string, { held: number; att: number }>();
  for (const e of r.log) {
    const k = e.date.slice(0, 7);
    const m = months.get(k) ?? { held: 0, att: 0 };
    m.held++;
    if (e.mark !== "A") m.att++;
    months.set(k, m);
  }
  if (months.size) {
    ensure(40);
    text(page, "Month-wise summary", M, y, 11, bold);
    y -= 16;
    for (const [k, m] of [...months.entries()].sort()) {
      ensure(14);
      const [yy, mm] = k.split("-").map(Number);
      const label = formatDate(`${yy}-${String(mm).padStart(2, "0")}-01`).slice(2);
      text(page, label, M + 2, y, 9);
      text(page, `${m.att}/${m.held} periods`, M + 110, y, 9);
      text(page, `${Math.floor((m.att * 1000) / m.held) / 10}%`, M + 220, y, 9, bold);
      y -= 14;
    }
    y -= 8;
  }

  // Claims
  ensure(40);
  text(page, "Leave & co-curricular claims", M, y, 11, bold);
  y -= 16;
  if (r.claims.length === 0) {
    text(page, "None filed this term.", M + 2, y, 9, font, MUTED);
    y -= 14;
  }
  for (const cl of r.claims) {
    ensure(14);
    text(page, `${CLAIM_LABEL[cl.claimType]}: ${formatDate(cl.startDate)} to ${formatDate(cl.endDate)}`, M + 2, y, 9);
    right(page, cl.status.replace("_", " "), W - M, y, 9, bold, cl.status === "APPROVED" ? BAND_COLOR.SAFE : cl.status === "REJECTED" ? BAND_COLOR.CRITICAL : MUTED);
    y -= 14;
  }
  y -= 10;

  // Policy + signatures
  ensure(110);
  const slabs = MARK_SLABS.map((s, i) => `${i === 0 ? ">=95" : `${s.min}-${MARK_SLABS[i - 1].min - 1}`}%: ${s.marks}`).join("  ");
  text(page, `Policy: Safe >= ${SAFE_PCT}% | Condonation ${MIN_PCT}-84.9% | Ineligible < ${MIN_PCT}%.  Marks: ${slabs}  <76%: 0`, M, y, 8, font, MUTED);
  y -= 12;
  text(page, "Effective attendance counts approved leave/claims as attended. Original class records are retained unaltered.", M, y, 8, font, MUTED);
  y -= 60;
  for (const [i, label] of ["Class Teacher", "Program Coordinator", "Parent / Guardian"].entries()) {
    const x = M + i * ((W - 2 * M) / 3);
    page.drawLine({ start: { x, y }, end: { x: x + 140, y }, thickness: 0.7, color: MUTED });
    text(page, label, x, y - 12, 9, font, MUTED);
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    text(p, `${r.profile.registerNumber} | Page ${i + 1} of ${pages.length} | As of ${formatDate(istNow().date)} (IST)`, M, 24, 8, font, MUTED);
  });
  return pdf.save();
}
