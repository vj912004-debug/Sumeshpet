import { istDateParts } from "./format";

/**
 * Indian financial year helpers. FY starts on `startMonth` (default April).
 * 15-05-2025 → "25-26"; 10-02-2026 → "25-26".
 */
export function fyStartYear(date: Date, startMonth = 4): number {
  const { year, month } = istDateParts(date);
  return month >= startMonth ? year : year - 1;
}

export function fyCode(date: Date, startMonth = 4): string {
  const start = fyStartYear(date, startMonth);
  const a = String(start % 100).padStart(2, "0");
  const b = String((start + 1) % 100).padStart(2, "0");
  return `${a}-${b}`;
}

/** Start/end as YYYY-MM-DD strings (date-only, timezone-free). */
export function fyRange(date: Date, startMonth = 4): { code: string; start: string; end: string } {
  const sy = fyStartYear(date, startMonth);
  const mm = String(startMonth).padStart(2, "0");
  const start = `${sy}-${mm}-01`;
  // end = day before next FY start
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const endYear = startMonth === 1 ? sy : sy + 1;
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  const end = `${endYear}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { code: fyCode(date, startMonth), start, end };
}
