import Decimal from "decimal.js";

/** Job costing (pure): estimated vs actual per work order; margin against the order value. */
export type CostInput = {
  bom: { requiredQty: Decimal.Value; stdRate: Decimal.Value }[];
  plannedHours: Decimal.Value;
  actualHours: Decimal.Value;
  labourRate: Decimal.Value;
  overheadPct: Decimal.Value;
  /** value of material issued − returned, at weighted-average cost */
  issuedValue: Decimal.Value;
  plannedJobWork?: Decimal.Value;
  actualJobWork: Decimal.Value;
  /** order value (taxable) for margin */
  saleValue?: Decimal.Value | null;
};
export type CostSide = { material: string; labour: string; jobWork: string; overhead: string; total: string };
export type JobCost = { estimated: CostSide; actual: CostSide; variance: string; variancePct: string | null; estMarginPct: string | null; actMarginPct: string | null };

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

function side(material: Decimal, labour: Decimal, jobWork: Decimal, overheadPct: Decimal.Value): CostSide {
  const overhead = r2(material.add(labour).add(jobWork).mul(overheadPct).div(100));
  const total = material.add(labour).add(jobWork).add(overhead);
  return { material: r2(material).toFixed(2), labour: r2(labour).toFixed(2), jobWork: r2(jobWork).toFixed(2), overhead: overhead.toFixed(2), total: r2(total).toFixed(2) };
}

export function jobCost(c: CostInput): JobCost {
  const estMaterial = c.bom.reduce((s, l) => s.add(new Decimal(l.requiredQty).mul(l.stdRate)), new Decimal(0));
  const estimated = side(estMaterial, new Decimal(c.plannedHours).mul(c.labourRate), new Decimal(c.plannedJobWork ?? 0), c.overheadPct);
  const actual = side(new Decimal(c.issuedValue), new Decimal(c.actualHours).mul(c.labourRate), new Decimal(c.actualJobWork), c.overheadPct);
  const variance = new Decimal(actual.total).sub(estimated.total);
  const pct = (cost: string) => (c.saleValue && new Decimal(c.saleValue).gt(0) ? new Decimal(c.saleValue).sub(cost).div(c.saleValue).mul(100).toDecimalPlaces(1).toString() : null);
  return {
    estimated, actual, variance: r2(variance).toFixed(2),
    variancePct: new Decimal(estimated.total).gt(0) ? variance.div(estimated.total).mul(100).toDecimalPlaces(1).toString() : null,
    estMarginPct: pct(estimated.total), actMarginPct: pct(actual.total),
  };
}

/** Progress of a work order = share of planned hours on finished stages (equal weights if none planned). */
export function workOrderProgress(cards: { status: string; plannedHours: Decimal.Value }[]): number {
  const live = cards.filter((c) => c.status !== "SKIPPED");
  if (!live.length) return 0;
  const total = live.reduce((s, c) => s.add(c.plannedHours), new Decimal(0));
  if (total.lte(0)) return Math.round((live.filter((c) => c.status === "DONE").length / live.length) * 100);
  const done = live.filter((c) => c.status === "DONE").reduce((s, c) => s.add(c.plannedHours), new Decimal(0));
  const half = live.filter((c) => c.status === "IN_PROGRESS").reduce((s, c) => s.add(new Decimal(c.plannedHours).div(2)), new Decimal(0));
  return Math.min(100, Math.round(done.add(half).div(total).mul(100).toNumber()));
}
