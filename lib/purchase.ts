import Decimal from "decimal.js";

/**
 * Purchase documents (pure): types, status machine, conversions,
 * 3-way match and TDS. Flow: IND → RFQ → PO → GRN → BILL (steps may be skipped:
 * IND → PO, PO → BILL for services).
 */
export const PURCHASE_DOC_TYPES = ["IND", "RFQ", "PO", "GRN", "BILL"] as const;
export type PurchaseDocType = (typeof PURCHASE_DOC_TYPES)[number];

export const PURCHASE_LABEL: Record<PurchaseDocType, string> = { IND: "Purchase indent", RFQ: "Request for quotation", PO: "Purchase order", GRN: "Goods receipt", BILL: "Purchase bill" };
export const PURCHASE_ROUTE: Record<PurchaseDocType, string> = { IND: "/buy/indents", RFQ: "/buy/rfqs", PO: "/buy/purchase-orders", GRN: "/buy/grn", BILL: "/buy/bills" };
export const PURCHASE_MODULE: Record<PurchaseDocType, string> = { IND: "buy.indent", RFQ: "buy.indent", PO: "buy.po", GRN: "buy.grn", BILL: "buy.bill" };

export type PurchaseAction = "submit" | "approve" | "reject" | "markSent" | "cancel" | "close";

const TRANSITIONS: Record<PurchaseAction, { from: string[]; to: string }> = {
  submit: { from: ["DRAFT"], to: "AUTO" },
  approve: { from: ["PENDING_APPROVAL"], to: "APPROVED" },
  reject: { from: ["PENDING_APPROVAL"], to: "DRAFT" },
  markSent: { from: ["APPROVED", "SENT"], to: "SENT" },
  cancel: { from: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT"], to: "CANCELLED" },
  close: { from: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"], to: "CLOSED" },
};
const ACTIONS: Record<PurchaseDocType, PurchaseAction[]> = {
  IND: ["submit", "approve", "reject", "cancel", "close"],
  RFQ: ["submit", "markSent", "cancel", "close"],
  PO: ["submit", "approve", "reject", "markSent", "cancel", "close"],
  GRN: ["submit", "cancel"],
  BILL: ["submit", "approve", "reject", "cancel"],
};

export function purchaseCanDo(t: PurchaseDocType, status: string, a: PurchaseAction): boolean {
  return ACTIONS[t].includes(a) && TRANSITIONS[a].from.includes(status);
}
export function purchaseNextStatus(t: PurchaseDocType, status: string, a: PurchaseAction, needsApproval = false): string {
  if (!purchaseCanDo(t, status, a)) throw new Error(`Cannot ${a} a ${PURCHASE_LABEL[t].toLowerCase()} that is ${purchaseStatusLabel(t, status).toLowerCase()}.`);
  const to = TRANSITIONS[a].to;
  return to === "AUTO" ? (needsApproval ? "PENDING_APPROVAL" : "APPROVED") : to;
}
export const purchaseActions = (t: PurchaseDocType, status: string) => ACTIONS[t].filter((a) => purchaseCanDo(t, status, a));

const BASE_LABEL: Record<string, string> = { DRAFT: "Draft", PENDING_APPROVAL: "Pending approval", APPROVED: "Approved", SENT: "Sent", PARTIALLY_CONVERTED: "Partly received", CONVERTED: "Received", CLOSED: "Closed", CANCELLED: "Cancelled" };
export function purchaseStatusLabel(t: string, status: string): string {
  if (t === "GRN" && status === "APPROVED") return "Posted";
  if (t === "BILL" && status === "APPROVED") return "Booked";
  if (t === "IND" && status === "PARTIALLY_CONVERTED") return "Partly ordered";
  if (t === "IND" && status === "CONVERTED") return "Ordered";
  if (t === "RFQ" && status === "SENT") return "Sent to vendors";
  if (t === "RFQ" && status === "CONVERTED") return "Awarded";
  if (t === "GRN" && status === "PARTIALLY_CONVERTED") return "Partly billed";
  if (t === "GRN" && status === "CONVERTED") return "Billed";
  return BASE_LABEL[status] ?? status;
}

export type PurchaseConversion = { to: PurchaseDocType; label: string };
export const PURCHASE_CONVERSIONS: Record<PurchaseDocType, PurchaseConversion[]> = {
  IND: [{ to: "RFQ", label: "Ask vendors for quotes" }, { to: "PO", label: "Create purchase order" }],
  RFQ: [],
  PO: [{ to: "GRN", label: "Receive goods (GRN)" }, { to: "BILL", label: "Book bill (services)" }],
  GRN: [{ to: "BILL", label: "Book purchase bill" }],
  BILL: [],
};
export const PURCHASE_CONVERTIBLE = ["APPROVED", "SENT", "PARTIALLY_CONVERTED"];
export const purchaseCanConvert = (from: PurchaseDocType, to: PurchaseDocType) => PURCHASE_CONVERSIONS[from].some((c) => c.to === to);

/** Quantity a GRN line counts against its PO: rejected goods are replaced, so only accepted counts. */
export const grnCountedQty = (l: { qty: Decimal.Value; acceptedQty?: Decimal.Value | null }) => new Decimal(l.acceptedQty ?? l.qty);

// ── 3-way match ──────────────────────────────────────────────

export type MatchLine = {
  lineNo: number; description: string;
  billQty: Decimal.Value; billRate: Decimal.Value;
  poRate: Decimal.Value | null;
  /** accepted at GRN (null = service line without GRN) */
  receivedQty: Decimal.Value | null;
  /** already booked on other (non-cancelled) bills against the same receipt */
  billedBefore: Decimal.Value;
  poQty?: Decimal.Value | null;
};
export type MatchResult = { status: "MATCHED" | "MISMATCH"; lines: { lineNo: number; ok: boolean; issues: string[] }[] };

/** Bill vs PO (rate) vs GRN (quantity). Rate tolerance in %, default 0. */
export function threeWayMatch(lines: MatchLine[], rateTolerancePct: Decimal.Value = 0): MatchResult {
  const out = lines.map((l) => {
    const issues: string[] = [];
    const qty = new Decimal(l.billQty);
    if (l.poRate == null) issues.push("No purchase order line.");
    else {
      const po = new Decimal(l.poRate);
      const limit = po.mul(new Decimal(100).add(rateTolerancePct)).div(100);
      if (new Decimal(l.billRate).gt(limit)) issues.push(`Rate ${new Decimal(l.billRate).toFixed(2)} is above the PO rate ${po.toFixed(2)}.`);
    }
    if (l.receivedQty != null) {
      const open = new Decimal(l.receivedQty).sub(l.billedBefore);
      if (qty.gt(open)) issues.push(`Billed ${qty.toString()} but only ${Decimal.max(0, open).toString()} received and not yet billed.`);
    } else if (l.poQty != null) {
      const open = new Decimal(l.poQty).sub(l.billedBefore);
      if (qty.gt(open)) issues.push(`Billed ${qty.toString()} but only ${Decimal.max(0, open).toString()} open on the PO.`);
    }
    return { lineNo: l.lineNo, ok: issues.length === 0, issues };
  });
  return { status: out.every((l) => l.ok) ? "MATCHED" : "MISMATCH", lines: out };
}

// ── TDS on purchase bills ────────────────────────────────────

/** Income-tax TDS sections used on vendor bills (rates for vendors with PAN). */
export const TDS_SECTIONS: Record<string, { label: string; ratePct: number; individualPct?: number }> = {
  "194C": { label: "194C Contractors / job work", ratePct: 2, individualPct: 1 },
  "194J": { label: "194J Professional / technical fees", ratePct: 10 },
  "194JB": { label: "194J(a) Technical services", ratePct: 2 },
  "194I": { label: "194I Rent of plant & machinery", ratePct: 2 },
  "194H": { label: "194H Commission", ratePct: 5 },
  "194Q": { label: "194Q Purchase of goods (> ₹50 L a year)", ratePct: 0.1 },
};

/** TDS on the taxable value (GST is excluded). No PAN → 20% (s. 206AA). */
export function tdsFor(section: string | null | undefined, taxable: Decimal.Value, opts: { pan?: string | null } = {}): { ratePct: string; amount: string } {
  if (!section || !TDS_SECTIONS[section]) return { ratePct: "0", amount: "0.00" };
  const s = TDS_SECTIONS[section];
  let rate = new Decimal(s.ratePct);
  const pan = opts.pan?.toUpperCase() ?? "";
  if (!pan) rate = new Decimal(20);
  else if (s.individualPct != null && (pan[3] === "P" || pan[3] === "H")) rate = new Decimal(s.individualPct);
  // TDS is rounded to the nearest rupee
  return { ratePct: rate.toString(), amount: new Decimal(taxable).mul(rate).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(2) };
}

export const COST_CENTRES: Record<string, string> = { MFG: "Manufacturing", SERVICE: "Service", RENTAL: "Rental", ADMIN: "Admin" };
