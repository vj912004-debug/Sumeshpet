import Decimal from "decimal.js";

/**
 * GST tax engine (pure, shared by client previews and server posting —
 * the server always recomputes; client totals are only a preview).
 *
 * - Intra-state (supplier state == place of supply) → CGST + SGST (half each)
 * - Inter-state → IGST
 * - Reverse charge: tax is computed and shown, but not added to the amount payable.
 * - Grand total is rounded to the nearest rupee; the difference is the round-off line.
 */

export type TaxLineInput = {
  qty: Decimal.Value;
  rate: Decimal.Value;
  discountPct?: Decimal.Value;
  taxRatePct: Decimal.Value;
};

export type TaxLineResult = {
  gross: string; // qty × rate
  discount: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  total: string; // taxable + tax
};

export type TaxTotals = {
  subtotal: string; // Σ gross
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
  isInterState: boolean;
  lines: TaxLineResult[];
  /** Tax summary by rate, for the invoice footer / HSN summary */
  byRate: { ratePct: string; taxable: string; cgst: string; sgst: string; igst: string }[];
};

const D = (v: Decimal.Value | undefined | null) => {
  try {
    return new Decimal(v === "" || v == null ? 0 : v);
  } catch {
    return new Decimal(0);
  }
};
const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function isInterState(supplierStateCode: string, placeOfSupply: string) {
  return supplierStateCode.trim() !== placeOfSupply.trim();
}

export function computeLine(l: TaxLineInput, interState: boolean): TaxLineResult {
  const gross = r2(D(l.qty).mul(D(l.rate)));
  const discount = r2(gross.mul(D(l.discountPct)).div(100));
  const taxable = gross.sub(discount);
  const rate = D(l.taxRatePct);
  let cgst = new Decimal(0), sgst = new Decimal(0), igst = new Decimal(0);
  if (interState) {
    igst = r2(taxable.mul(rate).div(100));
  } else {
    // compute each half separately so CGST == SGST exactly
    cgst = r2(taxable.mul(rate).div(200));
    sgst = cgst;
  }
  const total = taxable.add(cgst).add(sgst).add(igst);
  return { gross: gross.toFixed(2), discount: discount.toFixed(2), taxable: taxable.toFixed(2), cgst: cgst.toFixed(2), sgst: sgst.toFixed(2), igst: igst.toFixed(2), total: total.toFixed(2) };
}

export function computeTotals(
  lines: TaxLineInput[],
  opts: { supplierStateCode: string; placeOfSupply: string; reverseCharge?: boolean; roundToRupee?: boolean },
): TaxTotals {
  const inter = isInterState(opts.supplierStateCode, opts.placeOfSupply);
  const results = lines.map((l) => computeLine(l, inter));
  const sum = (k: keyof TaxLineResult) => results.reduce((s, r) => s.add(r[k]), new Decimal(0));
  const subtotal = sum("gross");
  const discountTotal = sum("discount");
  const taxableTotal = sum("taxable");
  const cgstTotal = sum("cgst");
  const sgstTotal = sum("sgst");
  const igstTotal = sum("igst");
  const taxTotal = cgstTotal.add(sgstTotal).add(igstTotal);
  const payable = opts.reverseCharge ? taxableTotal : taxableTotal.add(taxTotal);
  const grand = opts.roundToRupee === false ? payable : payable.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const roundOff = grand.sub(payable);

  const byRateMap = new Map<string, { taxable: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal }>();
  lines.forEach((l, i) => {
    const key = D(l.taxRatePct).toFixed(2);
    const r = results[i]!;
    const cur = byRateMap.get(key) ?? { taxable: new Decimal(0), cgst: new Decimal(0), sgst: new Decimal(0), igst: new Decimal(0) };
    byRateMap.set(key, { taxable: cur.taxable.add(r.taxable), cgst: cur.cgst.add(r.cgst), sgst: cur.sgst.add(r.sgst), igst: cur.igst.add(r.igst) });
  });

  return {
    subtotal: subtotal.toFixed(2),
    discountTotal: discountTotal.toFixed(2),
    taxableTotal: taxableTotal.toFixed(2),
    cgstTotal: cgstTotal.toFixed(2),
    sgstTotal: sgstTotal.toFixed(2),
    igstTotal: igstTotal.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    roundOff: roundOff.toFixed(2),
    grandTotal: grand.toFixed(2),
    isInterState: inter,
    lines: results,
    byRate: [...byRateMap.entries()]
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([ratePct, v]) => ({ ratePct, taxable: v.taxable.toFixed(2), cgst: v.cgst.toFixed(2), sgst: v.sgst.toFixed(2), igst: v.igst.toFixed(2) })),
  };
}

/**
 * Place of supply.
 * - Goods: the state where delivery ends (ship-to), falling back to billing.
 * - Services / rental: configurable. Default "SITE" uses the site (ship-to)
 *   state, matching the client brief; "BILLING" uses the recipient's
 *   registered state (GST default rule for B2B services, sec. 12(2)).
 */
export type ServicePosRule = "SITE" | "BILLING";

export function placeOfSupply(args: {
  kind: "MACHINE" | "SERVICE" | "RENTAL";
  billingStateCode: string;
  shippingStateCode?: string | null;
  servicePosRule?: ServicePosRule;
}): string {
  const ship = args.shippingStateCode || args.billingStateCode;
  if (args.kind === "MACHINE") return ship;
  return (args.servicePosRule ?? "SITE") === "SITE" ? ship : args.billingStateCode;
}
