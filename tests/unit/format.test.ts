import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatINR, formatINRCompact, formatIndianNumber, parseDate } from "@/lib/format";

describe("INR formatting", () => {
  it("uses Indian digit grouping", () => {
    expect(formatINR(123456)).toBe("₹1,23,456.00");
    expect(formatINR("12345678.9")).toBe("₹1,23,45,678.90");
    expect(formatINR(999)).toBe("₹999.00");
    expect(formatINR(0)).toBe("₹0.00");
  });
  it("handles negatives and rounding half-up without float error", () => {
    expect(formatINR(-1500.5)).toBe("-₹1,500.50");
    expect(formatIndianNumber("1.005")).toBe("1.01");
    expect(formatIndianNumber("100000000000000000.10")).toBe("1,00,00,00,00,00,00,00,000.10");
  });
  it("formats compact lakh / crore", () => {
    expect(formatINRCompact(12500000)).toBe("₹1.25 Cr");
    expect(formatINRCompact(450000)).toBe("₹4.50 L");
  });
});

describe("dates (Asia/Kolkata, DD-MM-YYYY)", () => {
  it("formats in IST even when UTC date differs", () => {
    // 20:00 UTC on 31 Mar = 01:30 IST on 1 Apr
    expect(formatDate(new Date("2026-03-31T20:00:00Z"))).toBe("01-04-2026");
    expect(formatDateTime(new Date("2026-03-31T20:00:00Z"))).toBe("01-04-2026 01:30");
  });
  it("parses DD-MM-YYYY and rejects impossible dates", () => {
    expect(formatDate(parseDate("15-08-2025"))).toBe("15-08-2025");
    expect(parseDate("31-02-2025")).toBeNull();
    expect(parseDate("2025-08-15")).toBeNull();
  });
});
