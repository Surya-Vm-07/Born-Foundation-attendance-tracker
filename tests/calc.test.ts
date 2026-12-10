import { describe, expect, it } from "vitest";
import {
  attendanceMarks,
  band,
  canMiss,
  classesNeeded,
  effectiveMark,
  formatPct,
  isCovered,
  summarize,
  trailingAbsentStreak,
} from "@/lib/attendance/calc";

describe("band thresholds (exact integer math)", () => {
  it("85.0% exactly is SAFE", () => {
    expect(band(17, 20)).toBe("SAFE");
    expect(band(85, 100)).toBe("SAFE");
  });
  it("84.9…% is WARNING even when it would display close to 85", () => {
    expect(band(84, 99)).toBe("WARNING"); // 84.848…
    expect(band(1699, 2000)).toBe("WARNING"); // 84.95
    expect(formatPct(1699, 2000)).toBe("84.9%"); // truncated, never rounds up to 85.0
  });
  it("75.0% exactly is WARNING; below is CRITICAL", () => {
    expect(band(3, 4)).toBe("WARNING");
    expect(band(74, 99)).toBe("CRITICAL"); // 74.74
    expect(band(1499, 2000)).toBe("CRITICAL"); // 74.95
  });
  it("no classes → NO_DATA", () => {
    expect(band(0, 0)).toBe("NO_DATA");
    expect(formatPct(0, 0)).toBe("—");
  });
  it("floating-point trap: 0.85 * 20 is not 17 in IEEE-754 but we are exact", () => {
    expect(band(17, 20)).toBe("SAFE");
    expect(band(57, 67)).toBe("SAFE"); // 85.07
    expect(band(56, 66)).toBe("WARNING"); // 84.84
  });
});

describe("5-mark slab", () => {
  const cases: Array<[number, number, number]> = [
    [100, 100, 5],
    [95, 100, 5],
    [949, 1000, 4], // 94.9
    [90, 100, 4],
    [899, 1000, 3],
    [85, 100, 3],
    [849, 1000, 2],
    [80, 100, 2],
    [799, 1000, 1],
    [76, 100, 1],
    [759, 1000, 0], // 75.9 → 0 (slab starts at 76)
    [75, 100, 0],
    [0, 100, 0],
    [0, 0, 0],
  ];
  it.each(cases)("%i/%i → %i marks", (a, c, m) => expect(attendanceMarks(a, c)).toBe(m));
});

describe("classes needed / can miss (target 85%)", () => {
  it("needed is the minimal x with (A+x)/(C+x) ≥ 85%", () => {
    for (let C = 1; C <= 150; C++) {
      for (let A = 0; A <= C; A++) {
        const x = classesNeeded(A, C);
        expect((A + x) * 100 >= 85 * (C + x)).toBe(true);
        if (x > 0) expect((A + x - 1) * 100 >= 85 * (C + x - 1)).toBe(false);
      }
    }
  });
  it("canMiss is the maximal y with A/(C+y) ≥ 85%", () => {
    for (let C = 1; C <= 150; C++) {
      for (let A = 0; A <= C; A++) {
        const y = canMiss(A, C);
        if (A * 100 >= 85 * C) {
          expect(A * 100 >= 85 * (C + y)).toBe(true);
          expect(A * 100 >= 85 * (C + y + 1)).toBe(false);
        } else {
          expect(y).toBe(0);
        }
      }
    }
  });
  it("worked examples", () => {
    // BF26SD003: 84/107 → x = ceil((85·107 − 100·84) / 15) = ceil(46.33) = 47
    expect(classesNeeded(84, 107)).toBe(47);
    expect((84 + 47) * 100 >= 85 * (107 + 47)).toBe(true);
    expect((84 + 46) * 100 >= 85 * (107 + 46)).toBe(false);
    // BF26SD002: 91/107 = 85.04% → can miss floor((9100 − 9095) / 85) = 0
    expect(canMiss(91, 107)).toBe(0);
    expect(canMiss(100, 107)).toBe(10); // 100/117 = 85.47%, 100/118 = 84.7%
  });
});

describe("effective status & leave coverage", () => {
  it("approved leave turns A into L without touching P", () => {
    expect(effectiveMark("ABSENT", true)).toBe("L");
    expect(effectiveMark("ABSENT", false)).toBe("A");
    expect(effectiveMark("PRESENT", true)).toBe("P");
    expect(effectiveMark("LEAVE_APPROVED", false)).toBe("L");
  });
  it("coverage is inclusive of both ends", () => {
    const r = [{ start: "2026-12-01", end: "2026-12-03" }];
    expect(isCovered("2026-12-01", r)).toBe(true);
    expect(isCovered("2026-12-03", r)).toBe(true);
    expect(isCovered("2026-12-04", r)).toBe(false);
  });
  it("summary uses effective attendance for band/marks, physical for actualBand", () => {
    const v = summarize({ conducted: 100, present: 70, absent: 15, leave: 15 });
    expect(v.effectivePct).toBe("85.0%");
    expect(v.band).toBe("SAFE");
    expect(v.actualBand).toBe("CRITICAL");
    expect(v.marks).toBe(3);
  });
});

describe("14-day consecutive absence streak", () => {
  const mk = (n: number, absentFrom: number) =>
    Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, allAbsent: i >= absentFrom }));
  it("counts the trailing run only", () => {
    const s = trailingAbsentStreak(mk(20, 6));
    expect(s.streak).toBe(14);
    expect(s.since).toBe("2026-11-07");
    expect(s.last).toBe("2026-11-20");
  });
  it("a present day today resets the streak", () => {
    const days = mk(20, 0);
    days[19].allAbsent = false;
    expect(trailingAbsentStreak(days).streak).toBe(0);
  });
  it("order of input does not matter", () => {
    expect(trailingAbsentStreak(mk(20, 6).reverse()).streak).toBe(14);
  });
});
