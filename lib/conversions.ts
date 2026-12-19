import Decimal from "decimal.js";
import type { SalesDocType } from "./doc-status";

/**
 * Conversion map — one place that says which document can become which, and
 * what is carried over. Every unit of a source line flows down exactly ONE
 * path (QTN → CPO → PI → SO, steps may be skipped), so a quantity can never
 * be converted twice (business rule 2).
 */
export type ConvertTarget = SalesDocType;

export type Conversion = { to: ConvertTarget; label: string; /** limit to these document kinds */ kinds?: string[] };

/**
 * Service documents can be invoiced directly. Machine invoices are made from the sales order
 * at dispatch (stock out of finished goods + e-invoice); rental invoices come from the billing run.
 * Credit notes are raised against a posted invoice, not through conversion.
 */
const SERVICE_INVOICE: Conversion = { to: "TI", label: "Create tax invoice", kinds: ["SERVICE"] };

export const CONVERSIONS: Record<"LEAD" | SalesDocType, Conversion[]> = {
  LEAD: [{ to: "QTN", label: "Create quotation" }],
  QTN: [
    { to: "CPO", label: "Record customer PO" },
    { to: "PI", label: "Convert to proforma" },
    { to: "SO", label: "Convert to sales order" },
    SERVICE_INVOICE,
  ],
  CPO: [
    { to: "PI", label: "Convert to proforma" },
    { to: "SO", label: "Convert to sales order" },
    SERVICE_INVOICE,
  ],
  PI: [{ to: "SO", label: "Convert to sales order" }],
  SO: [{ to: "TI", label: "Create tax invoice", kinds: ["SERVICE", "MACHINE"] }],
  TI: [],
  CN: [],
};

/** Conversions open to a document of this type and kind. */
export function conversionsFor(from: SalesDocType | "LEAD", kind?: string | null): Conversion[] {
  return CONVERSIONS[from].filter((c) => !c.kinds || (kind != null && c.kinds.includes(kind)));
}

/** Source statuses that allow conversion. */
export const CONVERTIBLE_STATUSES = ["APPROVED", "SENT", "PARTIALLY_CONVERTED"];

/** Header fields copied from source to target (lines are handled separately). */
export const HEADER_COPY_FIELDS = [
  "kind", "customerId", "billingAddressId", "shippingAddressId", "contactId", "customerName", "billingGstin",
  "billingAddress", "shippingAddress", "contactName", "placeOfSupply", "isInterState", "reverseCharge",
  "customerPoNo", "customerPoDate", "deliveryDate", "subject", "paymentTerms", "deliveryTerms", "warrantyTerms",
  "otherTerms", "notes", "salespersonId",
] as const;

export function canConvert(from: SalesDocType | "LEAD", to: ConvertTarget, kind?: string | null): boolean {
  return conversionsFor(from, kind).some((c) => c.to === to);
}

export type LineBalance = { lineId: string; qty: string; converted: string; remaining: string };

/**
 * Remaining quantity per source line = ordered − Σ(qty of child lines in
 * non-cancelled documents). Children of any target type count.
 */
export function lineBalances(
  sourceLines: { id: string; qty: Decimal.Value }[],
  childLines: { sourceLineId: string | null; qty: Decimal.Value; docStatus: string }[],
): LineBalance[] {
  return sourceLines.map((l) => {
    const converted = childLines
      .filter((c) => c.sourceLineId === l.id && c.docStatus !== "CANCELLED" && c.docStatus !== "REVISED")
      .reduce((s, c) => s.add(c.qty), new Decimal(0));
    const qty = new Decimal(l.qty);
    const remaining = Decimal.max(0, qty.sub(converted));
    return { lineId: l.id, qty: qty.toFixed(3), converted: converted.toFixed(3), remaining: remaining.toFixed(3) };
  });
}

/** Validate a requested conversion against balances. Returns a plain-language error or null. */
export function validateConversion(
  balances: LineBalance[],
  requested: { lineId: string; qty: Decimal.Value }[],
): string | null {
  if (requested.length === 0) return "Select at least one line with quantity to convert.";
  for (const r of requested) {
    const b = balances.find((x) => x.lineId === r.lineId);
    if (!b) return "A selected line does not belong to this document.";
    const q = new Decimal(r.qty);
    if (q.lte(0)) return "Quantity to convert must be more than zero.";
    if (q.gt(b.remaining)) return `Only ${new Decimal(b.remaining).toString()} remaining on a line; ${q.toString()} requested. Already converted quantity cannot be converted again.`;
  }
  return null;
}

/** Status of the source after conversion. */
export function statusAfterConversion(balances: LineBalance[]): "CONVERTED" | "PARTIALLY_CONVERTED" {
  return balances.every((b) => new Decimal(b.remaining).lte(0)) ? "CONVERTED" : "PARTIALLY_CONVERTED";
}
