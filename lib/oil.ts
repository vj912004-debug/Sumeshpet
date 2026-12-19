import Decimal from "decimal.js";

/**
 * Oil test evaluation (pure). Parameters and limits are configurable
 * (Settings → Masters → Oil tests). MIN parameters must stay at or above the
 * limit (BDV, IFT, flash point); MAX parameters at or below it (moisture,
 * acidity, tan delta).
 */
export type OilParam = { code: string; name: string; unit: string; direction: string; warnLimit: string | null; failLimit: string; sortOrder?: number };
export type Verdict = "PASS" | "WARN" | "FAIL";
export const VERDICT_LABEL: Record<Verdict, string> = { PASS: "Healthy", WARN: "Watch", FAIL: "Action needed" };
const RANK: Record<Verdict, number> = { PASS: 0, WARN: 1, FAIL: 2 };

export function evaluateValue(p: OilParam, value: Decimal.Value | null | undefined): Verdict | null {
  if (value === null || value === undefined || value === "") return null;
  let v: Decimal;
  try { v = new Decimal(value); } catch { return null; }
  const fail = new Decimal(p.failLimit);
  const warn = p.warnLimit != null && p.warnLimit !== "" ? new Decimal(p.warnLimit) : null;
  if (p.direction === "MAX") {
    if (v.gt(fail)) return "FAIL";
    if (warn && v.gt(warn)) return "WARN";
    return "PASS";
  }
  if (v.lt(fail)) return "FAIL";
  if (warn && v.lt(warn)) return "WARN";
  return "PASS";
}

const trim = (d: Decimal.Value) => new Decimal(d).toDecimalPlaces(4).toString();

export function limitText(p: OilParam): string {
  return `${p.direction === "MAX" ? "≤" : "≥"} ${trim(p.failLimit)} ${p.unit}`.trim();
}

export type ReadingResult = { verdict: Verdict; results: { code: string; name: string; unit: string; value: string; verdict: Verdict }[]; flags: string };

/** Overall verdict = worst parameter. Flags explain each failing/watch parameter in plain words. */
export function evaluateReading(params: OilParam[], values: Record<string, Decimal.Value | null | undefined>): ReadingResult {
  const results: ReadingResult["results"] = [];
  const notes: string[] = [];
  let worst: Verdict = "PASS";
  for (const p of [...params].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))) {
    const raw = values[p.code];
    const v = evaluateValue(p, raw);
    if (!v) continue;
    results.push({ code: p.code, name: p.name, unit: p.unit, value: trim(raw!), verdict: v });
    if (RANK[v] > RANK[worst]) worst = v;
    if (v !== "PASS") {
      const lim = v === "FAIL" ? p.failLimit : p.warnLimit!;
      notes.push(`${p.name} ${trim(raw!)} ${p.unit} ${p.direction === "MAX" ? "above" : "below"} ${trim(lim)} ${p.unit}`.replace(/\s+/g, " "));
    }
  }
  return { verdict: worst, results, flags: notes.join("; ") };
}

/** What to tell the customer / service manager. */
export function recommendation(verdict: Verdict, failingCodes: string[]): string {
  if (verdict === "PASS") return "Oil is within limits. Next routine test as per schedule.";
  const filtration = failingCodes.some((c) => ["BDV", "PPM"].includes(c));
  const ageing = failingCodes.some((c) => ["ACID", "TAND", "IFT"].includes(c));
  if (verdict === "FAIL") {
    if (filtration && ageing) return "Re-filtration with dry-out suggested; acidity/tan delta indicate ageing — consider reclamation or oil replacement.";
    if (filtration) return "Re-filtration suggested: dielectric strength / moisture outside limits.";
    if (ageing) return "Oil ageing: reclamation or oil replacement suggested.";
    return "Parameter outside limit: investigate.";
  }
  return "Approaching limits: re-test within 3 months.";
}

/** Per-parameter change between two readings (site report before/after). */
export function improvement(params: OilParam[], before: Record<string, unknown>, after: Record<string, unknown>) {
  return params
    .filter((p) => before[p.code] != null && after[p.code] != null && before[p.code] !== "" && after[p.code] !== "")
    .map((p) => {
      const b = new Decimal(before[p.code] as string);
      const a = new Decimal(after[p.code] as string);
      const better = p.direction === "MAX" ? a.lt(b) : a.gt(b);
      return { code: p.code, name: p.name, unit: p.unit, before: trim(b), after: trim(a), better, changed: !a.eq(b) };
    });
}
