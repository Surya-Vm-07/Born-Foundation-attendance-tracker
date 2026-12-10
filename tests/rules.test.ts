import { describe, expect, it } from "vitest";
import { checkClaim, claimDeadline, claimEligibility } from "@/lib/leave/rules";
import { addWorkingDays, dayOfWeek, istNow, addDays, diffDays } from "@/lib/time";
import { checkAttachment, safeFileName, sniffMime } from "@/lib/upload";
import { csvCell, toCsv } from "@/lib/csv";

describe("IST time handling", () => {
  it("18:45 UTC is already the next calendar day in IST", () => {
    const n = istNow(new Date("2026-12-09T18:45:00Z"));
    expect(n.date).toBe("2026-12-10");
    expect(n.time).toBe("00:15");
    expect(n.dayOfWeek).toBe(4); // Thursday
  });
  it("18:29 UTC is still the same IST day", () => {
    expect(istNow(new Date("2026-12-09T18:29:59Z")).date).toBe("2026-12-09");
  });
  it("calendar arithmetic is offset-free", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(diffDays("2026-12-01", "2026-12-10")).toBe(9);
    expect(dayOfWeek("2026-12-13")).toBe(7); // Sunday
  });
  it("working days skip Sundays", () => {
    // Fri 11 Dec + 2 working days = Mon 14 Dec (Sat counts, Sun skipped) → Sat 12, Mon 14
    expect(addWorkingDays("2026-12-11", 2)).toBe("2026-12-14");
  });
});

describe("claim rules", () => {
  const base = { termStart: "2026-11-01", present: 90, conducted: 100 };
  it("blocks below 75% actual attendance", () => {
    const r = checkClaim({ ...base, present: 74, type: "MEDICAL", startDate: "2026-12-01", endDate: "2026-12-02", today: "2026-12-03" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("LOW_ATTENDANCE");
    expect(claimEligibility(75, 100).eligible).toBe(true);
    expect(claimEligibility(1499, 2000).eligible).toBe(false);
  });
  it("medical: 3 days after the last day of leave, inclusive", () => {
    expect(claimDeadline("MEDICAL", "2026-12-02")).toBe("2026-12-05");
    expect(checkClaim({ ...base, type: "MEDICAL", startDate: "2026-12-01", endDate: "2026-12-02", today: "2026-12-05" }).ok).toBe(true);
    const late = checkClaim({ ...base, type: "MEDICAL", startDate: "2026-12-01", endDate: "2026-12-02", today: "2026-12-06" });
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.code).toBe("DEADLINE_PASSED");
  });
  it("co-curricular: 10 working days (Mon–Sat)", () => {
    // Sat 5 Dec + 10 working days: 7,8,9,10,11,12,14,15,16,17 → Thu 17 Dec
    expect(claimDeadline("CO_CURRICULAR", "2026-12-05")).toBe("2026-12-17");
    expect(checkClaim({ ...base, type: "CO_CURRICULAR", startDate: "2026-12-05", endDate: "2026-12-05", today: "2026-12-17" }).ok).toBe(true);
    expect(checkClaim({ ...base, type: "CO_CURRICULAR", startDate: "2026-12-05", endDate: "2026-12-05", today: "2026-12-18" }).ok).toBe(false);
  });
  it("rejects invalid ranges and future medical leave", () => {
    expect(checkClaim({ ...base, type: "PERSONAL", startDate: "2026-12-05", endDate: "2026-12-04", today: "2026-12-05" }).ok).toBe(false);
    expect(checkClaim({ ...base, type: "MEDICAL", startDate: "2026-12-09", endDate: "2026-12-12", today: "2026-12-10" }).ok).toBe(false);
    expect(checkClaim({ ...base, type: "PERSONAL", startDate: "2026-10-20", endDate: "2026-10-21", today: "2026-10-22" }).ok).toBe(false);
  });
});

describe("upload sanitisation", () => {
  const pdf = new TextEncoder().encode("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  it("detects type by magic bytes, not by name", () => {
    expect(sniffMime(pdf)?.mime).toBe("application/pdf");
    expect(sniffMime(png)?.mime).toBe("image/png");
    expect(sniffMime(new TextEncoder().encode("<html><script>"))).toBeNull();
  });
  it("rejects HTML renamed to .pdf, oversize files and active PDFs", () => {
    expect(checkAttachment(new TextEncoder().encode("<svg onload=alert(1)>"), "x.pdf").ok).toBe(false);
    expect(checkAttachment(new Uint8Array(2 * 1024 * 1024 + 1).fill(0x25), "x.pdf").ok).toBe(false);
    const evil = new TextEncoder().encode("%PDF-1.4\n<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>");
    expect(checkAttachment(evil, "x.pdf").ok).toBe(false);
    expect(checkAttachment(pdf, "../../etc/passwd.pdf")).toEqual({ ok: true, mime: "application/pdf", fileName: "etc-passwd.pdf" });
  });
  it("rebuilds file names", () => {
    expect(safeFileName("Médical certif<script>.exe", "png")).toBe("Medical-certif-script.png");
    expect(safeFileName("....", "pdf")).toBe("attachment.pdf");
  });
});

describe("CSV export", () => {
  it("neutralises formula injection and quotes", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+91 98")).toBe("'+91 98");
    expect(toCsv(["a", "b"], [["x,y", 1]])).toBe('a,b\r\n"x,y",1\r\n');
  });
});
