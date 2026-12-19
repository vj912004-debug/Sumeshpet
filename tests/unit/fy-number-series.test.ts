import { describe, expect, it } from "vitest";
import { fyCode, fyRange } from "@/lib/fy";
import { formatDocNo, withRevision } from "@/lib/number-series";

describe("financial year", () => {
  it("April–March boundaries (IST)", () => {
    expect(fyCode(new Date("2025-05-15T10:00:00+05:30"))).toBe("25-26");
    expect(fyCode(new Date("2026-03-31T23:59:00+05:30"))).toBe("25-26");
    expect(fyCode(new Date("2026-04-01T00:01:00+05:30"))).toBe("26-27");
    expect(fyCode(new Date("2099-12-31T12:00:00+05:30"))).toBe("99-00");
  });
  it("range", () => {
    expect(fyRange(new Date("2025-12-01T12:00:00+05:30"))).toEqual({ code: "25-26", start: "2025-04-01", end: "2026-03-31" });
    expect(fyRange(new Date("2025-06-01T12:00:00Z"), 1)).toEqual({ code: "25-26", start: "2025-01-01", end: "2025-12-31" });
  });
});

describe("number series", () => {
  it("formats default pattern", () => {
    expect(formatDocNo("{PREFIX}/{FY}/{SEQ}", { prefix: "QTN", fy: "25-26", seq: 45 })).toBe("QTN/25-26/0045");
  });
  it("supports branch token and collapses empty branch", () => {
    expect(formatDocNo("{PREFIX}/{BRANCH}/{FY}/{SEQ}", { prefix: "TI", fy: "25-26", branch: "VAD", seq: 7, padding: 5 })).toBe("TI/VAD/25-26/00007");
    expect(formatDocNo("{PREFIX}/{BRANCH}/{FY}/{SEQ}", { prefix: "TI", fy: "25-26", branch: null, seq: 7 })).toBe("TI/25-26/0007");
  });
  it("rejects invalid sequence", () => {
    expect(() => formatDocNo("{SEQ}", { prefix: "X", fy: "25-26", seq: 0 })).toThrow();
  });
  it("revision suffix", () => {
    expect(withRevision("QTN/25-26/0045", 0)).toBe("QTN/25-26/0045");
    expect(withRevision("QTN/25-26/0045", 2)).toBe("QTN/25-26/0045 R2");
  });
});
