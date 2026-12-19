/**
 * Calendar-date helpers on ISO strings ("YYYY-MM-DD"). Business dates (rental
 * periods, due dates) are dates, not instants, so they are handled as UTC
 * midnight to avoid time-zone drift. "Today" is always the Asia/Kolkata date.
 */
const DAY = 86400000;

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const toUtcDate = (s: string) => new Date(`${s}T00:00:00Z`);
/** Date-only value from a DB date column or ISO string. */
export const asIso = (d: Date | string | null | undefined): string | null => (d == null ? null : typeof d === "string" ? d.slice(0, 10) : isoDate(d));

export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function addDays(s: string, n: number): string {
  return isoDate(new Date(toUtcDate(s).getTime() + n * DAY));
}
/** Whole days from a to b (b − a). */
export function diffDays(a: string, b: string): number {
  return Math.round((toUtcDate(b).getTime() - toUtcDate(a).getTime()) / DAY);
}
/** Days in [a, b], both ends counted. */
export const daysInclusive = (a: string, b: string) => diffDays(a, b) + 1;
export const minIso = (...xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0]!;
export const maxIso = (...xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort().at(-1)!;

export function daysInMonth(s: string): number {
  const d = toUtcDate(s);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}
export function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01`;
}
export function monthEnd(s: string): string {
  return `${s.slice(0, 7)}-${String(daysInMonth(s)).padStart(2, "0")}`;
}
/** Add calendar months, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(s: string, n: number): string {
  const d = toUtcDate(s);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return isoDate(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))));
}
export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthLabel(s: string): string {
  return `${MONTH_NAMES[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}
