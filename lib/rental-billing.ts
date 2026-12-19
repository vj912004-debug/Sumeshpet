import Decimal from "decimal.js";
import { addDays, daysInMonth, daysInclusive, maxIso, minIso, monthEnd, monthStart } from "./dates";
import { formatDate, formatINR } from "./format";

/**
 * Rental billing engine (pure; business rule 3).
 *
 * - A machine is billed from its dispatch date to its return date, both days counted.
 * - Billing is in arrears by calendar month: a run for a month bills the days of that
 *   month that have passed (never future days), from the day after the last billed day.
 * - MONTH basis: a full calendar month = one monthly rate; a part month is pro-rata
 *   by days of that month (12 of 31 days = 12/31 × rate).
 * - WEEK basis: whole weeks × weekly rate + remaining days × weekly rate / 7.
 * - DAY basis: days × daily rate.
 * - Minimum period: when a machine comes back before the minimum period, the shortfall
 *   days are charged once, at the per-day equivalent of the rate (month ÷ 30, week ÷ 7).
 * - Extensions change the contract end date through an amendment; billing simply
 *   follows actual dispatch/return dates, so nothing already invoiced changes.
 */

export type Basis = "DAY" | "WEEK" | "MONTH";
export const BASIS_LABEL: Record<Basis, string> = { DAY: "per day", WEEK: "per week", MONTH: "per month" };

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function perDayRate(basis: Basis, rate: Decimal.Value): Decimal {
  const r = new Decimal(rate);
  return basis === "MONTH" ? r.div(30) : basis === "WEEK" ? r.div(7) : r;
}

export type Charge = { days: number; amount: string; note: string };

/** Charge for the dates [from, to] (inclusive) at a rate per basis unit. */
export function chargeForRange(basis: Basis, rate: Decimal.Value, from: string, to: string): Charge {
  const days = daysInclusive(from, to);
  if (days <= 0) return { days: 0, amount: "0.00", note: "" };
  const r = new Decimal(rate);
  if (basis === "DAY") return { days, amount: r2(r.mul(days)).toFixed(2), note: `${days} day${days === 1 ? "" : "s"} × ${formatINR(r)}` };
  if (basis === "WEEK") {
    const weeks = Math.floor(days / 7);
    const rem = days % 7;
    const amount = r.mul(weeks).add(r.div(7).mul(rem));
    const parts = [weeks ? `${weeks} week${weeks === 1 ? "" : "s"}` : "", rem ? `${rem} day${rem === 1 ? "" : "s"}` : ""].filter(Boolean);
    return { days, amount: r2(amount).toFixed(2), note: parts.join(" + ") };
  }
  // MONTH: walk calendar months
  let cursor = from;
  let amount = new Decimal(0);
  let full = 0;
  const partial: string[] = [];
  while (cursor <= to) {
    const segEnd = minIso(monthEnd(cursor), to);
    const segDays = daysInclusive(cursor, segEnd);
    const dim = daysInMonth(cursor);
    if (cursor === monthStart(cursor) && segDays === dim) {
      full += 1;
      amount = amount.add(r);
    } else {
      partial.push(`${segDays}/${dim} days`);
      amount = amount.add(r.mul(segDays).div(dim));
    }
    cursor = addDays(segEnd, 1);
  }
  const note = [full ? `${full} month${full === 1 ? "" : "s"}` : "", ...partial].filter(Boolean).join(" + ");
  return { days, amount: r2(amount).toFixed(2), note };
}

export type BillableLine = {
  id: string;
  description: string;
  machineLabel: string;
  rate: Decimal.Value;
  hsnSac: string;
  taxRatePct: Decimal.Value;
  status: string; // BOOKED | DISPATCHED | RETURNED | CANCELLED
  dispatchedAt: string | null;
  returnedAt: string | null;
  billedUpTo: string | null;
  minChargeBilled: boolean;
};

/** Dates of [periodFrom, periodTo] not yet billed for this line, capped at `asOf` (no future days). */
export function billingWindow(line: Pick<BillableLine, "dispatchedAt" | "returnedAt" | "billedUpTo" | "status">, periodFrom: string, periodTo: string, asOf: string): { from: string; to: string } | null {
  if (!line.dispatchedAt || line.status === "CANCELLED" || line.status === "BOOKED") return null;
  const from = maxIso(periodFrom, line.dispatchedAt, line.billedUpTo ? addDays(line.billedUpTo, 1) : null);
  const to = minIso(periodTo, line.returnedAt ?? asOf, asOf);
  return from <= to ? { from, to } : null;
}

/** Shortfall days against the minimum period, once the machine is back. */
export function minimumShortfall(line: Pick<BillableLine, "dispatchedAt" | "returnedAt">, minDays: number): number {
  if (!line.dispatchedAt || !line.returnedAt) return 0;
  return Math.max(0, minDays - daysInclusive(line.dispatchedAt, line.returnedAt));
}

export type PlannedLine = {
  kind: "RENT" | "MINIMUM" | "OPERATOR" | "TRANSPORT" | "DAMAGE";
  rentalLineId: string | null;
  damageId: string | null;
  description: string;
  hsnSac: string;
  uomCode: string;
  qty: string;
  rate: string;
  taxRatePct: string;
  periodFrom: string | null;
  periodTo: string | null;
  billingNote: string;
};

export type ContractTerms = {
  basis: Basis;
  minDays: number;
  transportCharges: Decimal.Value;
  transportBilled: boolean;
  operatorRequired: boolean;
  operatorDayRate: Decimal.Value;
};

export type InvoicePlan = {
  lines: PlannedLine[];
  /** new billedUpTo per contract line */
  billedUpTo: Record<string, string>;
  minChargeLineIds: string[];
  damageIds: string[];
  billsTransport: boolean;
  taxable: string;
};

/** Everything a contract owes for a period. Empty `lines` means nothing to bill. */
export function planInvoice(
  terms: ContractTerms,
  lines: BillableLine[],
  damages: { id: string; description: string; chargeAmount: Decimal.Value; machineLabel: string }[],
  periodFrom: string,
  periodTo: string,
  asOf: string,
): InvoicePlan {
  const out: PlannedLine[] = [];
  const billedUpTo: Record<string, string> = {};
  const minChargeLineIds: string[] = [];
  let operatorDays = 0;
  let opFrom: string | null = null;
  let opTo: string | null = null;
  const defaultTax = lines[0]?.taxRatePct?.toString() ?? "18";
  const defaultSac = lines[0]?.hsnSac ?? "997319";

  for (const l of lines) {
    const w = billingWindow(l, periodFrom, periodTo, asOf);
    if (w) {
      const c = chargeForRange(terms.basis, l.rate, w.from, w.to);
      out.push({
        kind: "RENT", rentalLineId: l.id, damageId: null,
        description: `${l.description} — ${l.machineLabel}\nRent ${formatDate(w.from)} to ${formatDate(w.to)} (${c.note}) @ ${formatINR(l.rate)} ${BASIS_LABEL[terms.basis]}`,
        hsnSac: l.hsnSac, uomCode: "LOT", qty: "1", rate: c.amount, taxRatePct: new Decimal(l.taxRatePct).toFixed(2),
        periodFrom: w.from, periodTo: w.to, billingNote: c.note,
      });
      billedUpTo[l.id] = w.to;
      operatorDays += c.days;
      opFrom = opFrom ? minIso(opFrom, w.from) : w.from;
      opTo = opTo ? maxIso(opTo, w.to) : w.to;
    }
    const lastBilled = billedUpTo[l.id] ?? l.billedUpTo;
    // minimum period: once returned and billed up to the return date
    if (l.returnedAt && !l.minChargeBilled && l.returnedAt <= periodTo && lastBilled && lastBilled >= l.returnedAt) {
      const short = minimumShortfall(l, terms.minDays);
      if (short > 0) {
        const perDay = r2(perDayRate(terms.basis, l.rate));
        out.push({
          kind: "MINIMUM", rentalLineId: l.id, damageId: null,
          description: `Minimum rental period charge — ${l.machineLabel}\nMinimum ${terms.minDays} days; used ${terms.minDays - short} days; balance ${short} days`,
          hsnSac: l.hsnSac, uomCode: "DAY", qty: String(short), rate: perDay.toFixed(2), taxRatePct: new Decimal(l.taxRatePct).toFixed(2),
          periodFrom: null, periodTo: null, billingNote: `${short} shortfall days`,
        });
        minChargeLineIds.push(l.id);
      }
    }
  }

  const billsTransport = !terms.transportBilled && new Decimal(terms.transportCharges).gt(0) && out.some((l) => l.kind === "RENT");
  if (billsTransport) {
    out.push({ kind: "TRANSPORT", rentalLineId: null, damageId: null, description: "Transportation charges (to and from site)", hsnSac: defaultSac, uomCode: "LOT", qty: "1", rate: new Decimal(terms.transportCharges).toFixed(2), taxRatePct: defaultTax, periodFrom: null, periodTo: null, billingNote: "" });
  }
  if (terms.operatorRequired && operatorDays > 0 && new Decimal(terms.operatorDayRate).gt(0)) {
    out.push({ kind: "OPERATOR", rentalLineId: null, damageId: null, description: `Operator charges ${formatDate(opFrom)} to ${formatDate(opTo)}`, hsnSac: defaultSac, uomCode: "DAY", qty: String(operatorDays), rate: new Decimal(terms.operatorDayRate).toFixed(2), taxRatePct: defaultTax, periodFrom: opFrom, periodTo: opTo, billingNote: `${operatorDays} machine-days` });
  }
  const damageIds: string[] = [];
  for (const d of damages) {
    if (new Decimal(d.chargeAmount).lte(0)) continue;
    out.push({ kind: "DAMAGE", rentalLineId: null, damageId: d.id, description: `Damage charges — ${d.machineLabel}\n${d.description}`, hsnSac: defaultSac, uomCode: "LOT", qty: "1", rate: new Decimal(d.chargeAmount).toFixed(2), taxRatePct: defaultTax, periodFrom: null, periodTo: null, billingNote: "" });
    damageIds.push(d.id);
  }
  const taxable = out.reduce((s, l) => s.add(new Decimal(l.qty).mul(l.rate)), new Decimal(0));
  return { lines: out, billedUpTo, minChargeLineIds, damageIds, billsTransport, taxable: r2(taxable).toFixed(2) };
}
