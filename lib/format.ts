import Decimal from "decimal.js";

export const APP_TIME_ZONE = "Asia/Kolkata";

type Numeric = string | number | Decimal | { toString(): string };

/** Group an integer string the Indian way: 12,34,56,789 */
function groupIndian(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
}

/**
 * Format a number with Indian digit grouping, without going through float.
 * formatIndianNumber("123456.5") → "1,23,456.50"
 */
export function formatIndianNumber(value: Numeric, fractionDigits = 2): string {
  const d = new Decimal(value.toString());
  const fixed = d.abs().toFixed(fractionDigits, Decimal.ROUND_HALF_UP);
  const [intPart = "0", frac] = fixed.split(".");
  const sign = d.isNegative() && !d.isZero() ? "-" : "";
  return sign + groupIndian(intPart) + (frac !== undefined ? "." + frac : "");
}

/** ₹1,23,456.00 (negative: -₹1,23,456.00) */
export function formatINR(value: Numeric, fractionDigits = 2): string {
  const s = formatIndianNumber(value, fractionDigits);
  return s.startsWith("-") ? "-₹" + s.slice(1) : "₹" + s;
}

/** Compact INR for cockpit tiles: ₹1.25 Cr, ₹4.50 L, ₹12.3 K */
export function formatINRCompact(value: Numeric): string {
  const d = new Decimal(value.toString());
  const abs = d.abs();
  const sign = d.isNegative() ? "-" : "";
  if (abs.gte(1e7)) return `${sign}₹${abs.div(1e7).toFixed(2)} Cr`;
  if (abs.gte(1e5)) return `${sign}₹${abs.div(1e5).toFixed(2)} L`;
  if (abs.gte(1e3)) return `${sign}₹${abs.div(1e3).toFixed(1)} K`;
  return `${sign}₹${abs.toFixed(0)}`;
}

function partsIST(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { d: get("day"), m: get("month"), y: get("year"), h: get("hour"), min: get("minute") };
}

/** DD-MM-YYYY in Asia/Kolkata */
export function formatDate(input: Date | string | null | undefined): string {
  if (!input) return "";
  const { d, m, y } = partsIST(new Date(input));
  return `${d}-${m}-${y}`;
}

/** DD-MM-YYYY HH:mm in Asia/Kolkata */
export function formatDateTime(input: Date | string | null | undefined): string {
  if (!input) return "";
  const { d, m, y, h, min } = partsIST(new Date(input));
  return `${d}-${m}-${y} ${h}:${min}`;
}

/** Parse DD-MM-YYYY to a Date at IST midnight. Returns null when invalid. */
export function parseDate(s: string): Date | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const date = new Date(`${yyyy}-${mm}-${dd}T00:00:00+05:30`);
  if (Number.isNaN(date.getTime())) return null;
  // reject 31-02-2025 etc.
  if (formatDate(date) !== `${dd}-${mm}-${yyyy}`) return null;
  return date;
}

/** Calendar parts of a date as seen in IST. */
export function istDateParts(date: Date): { year: number; month: number; day: number } {
  const { d, m, y } = partsIST(date);
  return { year: Number(y), month: Number(m), day: Number(d) };
}
