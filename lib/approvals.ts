import Decimal from "decimal.js";
import { formatINR } from "./format";

export type RuleMetric = "DISCOUNT_PCT" | "GRAND_TOTAL" | "CREDIT_LIMIT" | "BELOW_FLOOR";

export type Rule = { id: string; name: string; docType: string; metric: RuleMetric | string; threshold: Decimal.Value; approverRoleKey: string; isActive: boolean };

export type DocMetrics = {
  docType: string;
  maxDiscountPct: Decimal.Value;
  grandTotal: Decimal.Value;
  /** outstanding + this document, compared to creditLimit */
  creditExposure?: Decimal.Value;
  creditLimit?: Decimal.Value;
  /** lines priced below the item floor */
  belowFloorLines?: number;
};

export type Triggered = { ruleId: string; metric: string; approverRoleKey: string; reason: string };

const inr = (v: Decimal.Value) => formatINR(new Decimal(v), 0);

/** Evaluate approval rules for a document. Pure. */
export function evaluateRules(rules: Rule[], m: DocMetrics): Triggered[] {
  const out: Triggered[] = [];
  for (const r of rules) {
    if (!r.isActive || r.docType !== m.docType) continue;
    const t = new Decimal(r.threshold);
    if (r.metric === "DISCOUNT_PCT" && new Decimal(m.maxDiscountPct).gt(t)) {
      out.push({ ruleId: r.id, metric: r.metric, approverRoleKey: r.approverRoleKey, reason: `Discount ${new Decimal(m.maxDiscountPct).toString()}% exceeds the ${t.toString()}% limit.` });
    }
    if (r.metric === "GRAND_TOTAL" && new Decimal(m.grandTotal).gt(t)) {
      out.push({ ruleId: r.id, metric: r.metric, approverRoleKey: r.approverRoleKey, reason: `Value ${inr(m.grandTotal)} is above ${inr(t)}.` });
    }
    if (r.metric === "CREDIT_LIMIT" && m.creditLimit !== undefined && m.creditExposure !== undefined) {
      const limit = new Decimal(m.creditLimit);
      const exp = new Decimal(m.creditExposure);
      if (limit.gt(0) && exp.gt(limit)) {
        out.push({ ruleId: r.id, metric: r.metric, approverRoleKey: r.approverRoleKey, reason: `Credit exposure ${inr(exp)} exceeds the limit of ${inr(limit)} by ${inr(exp.sub(limit))}.` });
      }
    }
    if (r.metric === "BELOW_FLOOR" && (m.belowFloorLines ?? 0) > 0) {
      out.push({ ruleId: r.id, metric: r.metric, approverRoleKey: r.approverRoleKey, reason: `${m.belowFloorLines} line(s) priced below the floor rate.` });
    }
  }
  return out;
}

export const METRIC_LABEL: Record<string, string> = {
  DISCOUNT_PCT: "Discount % above",
  GRAND_TOTAL: "Document value above (₹)",
  CREDIT_LIMIT: "Customer credit limit exceeded",
  BELOW_FLOOR: "Rate below item floor price",
};
