import Decimal from "decimal.js";
import { addDays, addMonths, daysInclusive, diffDays, minIso } from "./dates";

/** AMC scheduling and billing (pure). */
export type BillingFrequency = "UPFRONT" | "HALF_YEARLY" | "QUARTERLY" | "MONTHLY";
export const FREQUENCY_LABEL: Record<BillingFrequency, string> = { UPFRONT: "Upfront", HALF_YEARLY: "Half-yearly", QUARTERLY: "Quarterly", MONTHLY: "Monthly" };
const MONTHS: Record<BillingFrequency, number> = { UPFRONT: 0, HALF_YEARLY: 6, QUARTERLY: 3, MONTHLY: 1 };

/** Visits spread evenly over the contract: visit k is due in the middle of its slot. */
export function scheduleVisits(start: string, end: string, visitsPerYear: number): string[] {
  const total = daysInclusive(start, end);
  if (total <= 0 || visitsPerYear <= 0) return [];
  const n = Math.max(1, Math.round((visitsPerYear * total) / 365));
  return Array.from({ length: n }, (_, k) => addDays(start, Math.floor(((k + 0.5) * total) / n)));
}

export type BillingPeriod = { seq: number; from: string; to: string; amount: string };

/** Billing periods with the value split equally; the last period absorbs rounding. */
export function billingPeriods(start: string, end: string, freq: BillingFrequency, value: Decimal.Value): BillingPeriod[] {
  const step = MONTHS[freq];
  const ranges: { from: string; to: string }[] = [];
  if (!step) ranges.push({ from: start, to: end });
  else {
    let from = start;
    for (let i = 1; from <= end && i < 200; i++) {
      const to = minIso(addDays(addMonths(start, step * i), -1), end);
      ranges.push({ from, to });
      from = addDays(to, 1);
    }
  }
  const total = new Decimal(value);
  const each = total.div(ranges.length).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  return ranges.map((r, i) => ({ seq: i + 1, ...r, amount: (i === ranges.length - 1 ? total.sub(each.mul(ranges.length - 1)) : each).toFixed(2) }));
}

/** Renewal is drafted `daysBefore` days ahead of expiry. */
export function renewalDue(end: string, today: string, daysBefore = 30): boolean {
  const left = diffDays(today, end);
  return left >= 0 && left <= daysBefore;
}

/** Proposed renewal: same length, starting the day after expiry. */
export function renewalPeriod(start: string, end: string): { start: string; end: string } {
  const months = Math.max(1, Math.round(daysInclusive(start, end) / 30.4));
  const s = addDays(end, 1);
  return { start: s, end: addDays(addMonths(s, months), -1) };
}
