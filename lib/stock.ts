import Decimal from "decimal.js";

/**
 * Stock valuation (pure): weighted-average cost per item per location.
 * Receipts change the average; issues go out at the current average and
 * never change it. Stock may not go negative unless the location allows it
 * (business rule 7).
 */
export type Balance = { qty: Decimal.Value; value: Decimal.Value };
export type Moved = { qty: string; value: string; rate: string; movedValue: string };

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const r4 = (d: Decimal) => d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

export class StockError extends Error {}

export function avgRate(b: Balance): Decimal {
  const q = new Decimal(b.qty);
  return q.gt(0) ? new Decimal(b.value).div(q) : new Decimal(0);
}

/** Goods in at `rate` (GRN, return, transfer-in, positive adjustment). */
export function stockIn(b: Balance, qty: Decimal.Value, rate: Decimal.Value): Moved {
  const q = new Decimal(qty);
  if (q.lte(0)) throw new StockError("Quantity in must be more than zero.");
  const moved = r2(q.mul(rate));
  const newQty = new Decimal(b.qty).add(q);
  // A negative balance being refilled: value restarts from this receipt's rate.
  const newValue = new Decimal(b.qty).lt(0) ? r2(newQty.mul(rate)) : r2(new Decimal(b.value).add(moved));
  return { qty: newQty.toFixed(3), value: newValue.toFixed(2), rate: r4(new Decimal(rate)).toString(), movedValue: moved.toFixed(2) };
}

/** Goods out at the current average (issue, dispatch, transfer-out, negative adjustment). */
export function stockOut(b: Balance, qty: Decimal.Value, opts: { allowNegative?: boolean; itemLabel?: string; fallbackRate?: Decimal.Value } = {}): Moved {
  const q = new Decimal(qty);
  if (q.lte(0)) throw new StockError("Quantity out must be more than zero.");
  const have = new Decimal(b.qty);
  if (q.gt(have) && !opts.allowNegative) {
    throw new StockError(`${opts.itemLabel ?? "Item"}: only ${have.toString()} in stock, ${q.toString()} needed. Stock cannot go negative here.`);
  }
  const rate = have.gt(0) ? avgRate(b) : new Decimal(opts.fallbackRate ?? 0);
  const newQty = have.sub(q);
  // Taking the last unit takes the remaining value exactly (no rounding residue).
  const moved = newQty.eq(0) ? new Decimal(b.value) : r2(q.mul(rate));
  const newValue = newQty.eq(0) ? new Decimal(0) : r2(new Decimal(b.value).sub(moved));
  return { qty: newQty.toFixed(3), value: newValue.toFixed(2), rate: r4(rate).toString(), movedValue: r2(moved).toFixed(2) };
}

/** Physical count: the signed difference to post. */
export function countDifference(systemQty: Decimal.Value, countedQty: Decimal.Value): string {
  return new Decimal(countedQty).sub(systemQty).toFixed(3);
}

/** Item types that are held in stock (services, rental fleet and options are not). */
export const STOCKED_TYPES = ["RAW", "BOUGHT_OUT", "CONSUMABLE", "FINISHED", "SPARE"];
export const isStocked = (type: string) => STOCKED_TYPES.includes(type);

export const STOCK_DOC_LABEL: Record<string, string> = { ISSUE: "Material issue", RETURN: "Material return", TRANSFER: "Stock transfer", ADJUST: "Stock adjustment", GATEPASS: "Gate pass" };
export const STOCK_DOC_PREFIX: Record<string, string> = { ISSUE: "MI", RETURN: "MR", TRANSFER: "STR", ADJUST: "ADJ", GATEPASS: "GP" };
export const STOCK_REF_LABEL: Record<string, string> = { OPENING: "Opening", GRN: "Goods receipt", ISSUE: "Issue", RETURN: "Return", TRANSFER: "Transfer", ADJUST: "Adjustment", WO_RECEIPT: "Production", DISPATCH: "Dispatch", REVERSAL: "Reversal" };
