import Decimal from "decimal.js";
import { formatINR } from "./format";

export type RuleMetric = "DISCOUNT_PCT" | "GRAND_TOTAL" | "CREDIT_LIMIT" | "BELOW_FLOOR" | "OVERDUE_DAYS";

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
  /** days the customer's oldest unpaid invoice is past due */
  overdueDays?: number;
};

export type Triggered = { ruleId: string; metric: string; approverRoleKey: string; reason: string };

export type PriceLine = {
  rate: Decimal.Value;
  discountPct: Decimal.Value;
  floorPrice?: Decimal.Value | null;
  /** price terms of the line it was converted from (that document was already approved) */
  source?: { rate: Decimal.Value; discountPct: Decimal.Value } | null;
};

const net = (rate: Decimal.Value, disc: Decimal.Value) => new Decimal(rate).mul(new Decimal(100).sub(disc)).div(100);

/** A converted line keeps its approved price when the discount is not higher and the net rate not lower. */
export function keepsApprovedPrice(l: PriceLine): boolean {
  if (!l.source) return false;
  return new Decimal(l.discountPct).lte(l.source.discountPct) && net(l.rate, l.discountPct).gte(net(l.source.rate, l.source.discountPct));
}

/**
 * Discount and floor-price metrics for approval. Lines carried over unchanged from an
 * approved document are left out: that price was already approved upstream, so the
 * proforma / sales order does not ask again. Only new or worsened prices count.
 */
export function priceMetrics(lines: PriceLine[]) {
  const fresh = lines.filter((l) => !keepsApprovedPrice(l));
  const maxDiscountPct = fresh.reduce((m, l) => Decimal.max(m, l.discountPct), new Decimal(0));
  const belowFloorLines = fresh.filter((l) => l.floorPrice != null && new Decimal(l.floorPrice).gt(0) && net(l.rate, l.discountPct).lt(l.floorPrice)).length;
  return { maxDiscountPct: maxDiscountPct.toString(), belowFloorLines, carriedLines: lines.length - fresh.length };
}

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
    if (r.metric === "OVERDUE_DAYS" && (m.overdueDays ?? 0) > t.toNumber()) {
      out.push({ ruleId: r.id, metric: r.metric, approverRoleKey: r.approverRoleKey, reason: `An invoice is ${m.overdueDays} days overdue (allowed ${t.toString()}).` });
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
  OVERDUE_DAYS: "Any invoice overdue by more than (days)",
  BELOW_FLOOR: "Rate below item floor price",
};
