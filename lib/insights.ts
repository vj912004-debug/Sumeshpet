import Decimal from "decimal.js";
import { addDays, addMonths, diffDays } from "./dates";

/** Owner cockpit and report library helpers (pure). */

/** The last n month keys ("yyyy-mm"), oldest first, ending with the month of `asOf`. */
export function lastMonths(asOf: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addMonths(`${asOf.slice(0, 7)}-01`, i - n + 1).slice(0, 7));
}

/** Bucket dated amounts into month keys; missing months are zero. */
export function monthlySeries(rows: { date: string; amount: Decimal.Value }[], months: string[]): { month: string; value: string }[] {
  const sums = new Map(months.map((m) => [m, new Decimal(0)]));
  for (const r of rows) {
    const k = r.date.slice(0, 7);
    const cur = sums.get(k);
    if (cur) sums.set(k, cur.add(r.amount));
  }
  return months.map((m) => ({ month: m, value: sums.get(m)!.toFixed(2) }));
}

/** Change from previous to current as a percentage (null when there is no base). */
export function pctChange(current: Decimal.Value, previous: Decimal.Value): number | null {
  const p = new Decimal(previous);
  if (p.eq(0)) return null;
  return new Decimal(current).sub(p).div(p.abs()).mul(100).toDecimalPlaces(1).toNumber();
}

/** Month-to-date comparison: this month so far vs the same days of last month. */
export function sameDaysLastMonth(asOf: string): { from: string; to: string } {
  const from = addMonths(`${asOf.slice(0, 7)}-01`, -1);
  const day = Number(asOf.slice(8, 10));
  const lastDay = Number(addDays(`${asOf.slice(0, 7)}-01`, -1).slice(8, 10));
  return { from, to: `${from.slice(0, 7)}-${String(Math.min(day, lastDay)).padStart(2, "0")}` };
}

export type CashFlowItem = { date: string; amount: Decimal.Value; kind: "in" | "out"; source: string };

/**
 * Weekly cash-flow forecast from a starting cash position. Inflows: open
 * receivables by due date (overdue ones are expected in the first week, weighted
 * by `overdueCollectPct`), milestone billing and rental billing; outflows:
 * payables by due date and payroll. Week 1 starts on `asOf`.
 */
export function cashFlowForecast(opening: Decimal.Value, items: CashFlowItem[], asOf: string, weeks = 8, overdueCollectPct = 50) {
  const out = Array.from({ length: weeks }, (_, i) => ({ week: i + 1, from: addDays(asOf, i * 7), to: addDays(asOf, i * 7 + 6), inflow: new Decimal(0), outflow: new Decimal(0), closing: new Decimal(0), sources: {} as Record<string, string> }));
  for (const it of items) {
    let idx = Math.floor(diffDays(asOf, it.date) / 7);
    let amt = new Decimal(it.amount);
    if (idx < 0) { idx = 0; if (it.kind === "in") amt = amt.mul(overdueCollectPct).div(100); }
    if (idx >= weeks) continue;
    const w = out[idx]!;
    if (it.kind === "in") w.inflow = w.inflow.add(amt); else w.outflow = w.outflow.add(amt);
    w.sources[it.source] = new Decimal(w.sources[it.source] ?? 0).add(it.kind === "in" ? amt : amt.neg()).toFixed(2);
  }
  let bal = new Decimal(opening);
  for (const w of out) { bal = bal.add(w.inflow).sub(w.outflow); w.closing = bal; }
  const lowest = out.reduce((m, w) => (w.closing.lt(m.closing) ? w : m), out[0]!);
  return {
    weeks: out.map((w) => ({ week: w.week, from: w.from, to: w.to, inflow: w.inflow.toFixed(2), outflow: w.outflow.toFixed(2), closing: w.closing.toFixed(2), sources: w.sources })),
    lowest: { week: lowest.week, closing: lowest.closing.toFixed(2) },
    goesNegative: out.some((w) => w.closing.lt(0)),
  };
}

/** SLA hit rate in percent (null when nothing was due). */
export const slaPct = (met: number, total: number) => (total ? Math.round((met / total) * 1000) / 10 : null);

/**
 * Next run of a scheduled report (Asia/Kolkata wall clock, returned as UTC).
 * DAILY at `hour`; WEEKLY on `dayOf` (0 = Sunday … 6); MONTHLY on day `dayOf` (1–28).
 */
export function nextRunAt(freq: "DAILY" | "WEEKLY" | "MONTHLY", hour: number, dayOf: number | null, after: Date): Date {
  const IST = 330 * 60000;
  const local = new Date(after.getTime() + IST);
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, hour, 0, 0) - IST);
  let y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  for (let i = 0; i < 400; i++) {
    const cand = at(y, m, d);
    const dow = new Date(Date.UTC(y, m, d)).getUTCDay();
    const ok = freq === "DAILY" || (freq === "WEEKLY" && dow === (dayOf ?? 1)) || (freq === "MONTHLY" && d === Math.min(28, Math.max(1, dayOf ?? 1)));
    if (ok && cand.getTime() > after.getTime()) return cand;
    const next = new Date(Date.UTC(y, m, d + 1));
    y = next.getUTCFullYear(); m = next.getUTCMonth(); d = next.getUTCDate();
  }
  throw new Error("Could not find the next run.");
}
