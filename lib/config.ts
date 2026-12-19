import type { ServicePosRule } from "./tax";
import type { SlaHours } from "./sla";

/**
 * Business settings that the client still has to confirm (brief §11).
 * Kept in one place; Phase 4 moves them to a Settings screen.
 */
export const BUSINESS_CONFIG = {
  /** Place of supply for service & rental documents. */
  servicePosRule: "SITE" as ServicePosRule,
  /** Default validity of a quotation, in days. */
  quoteValidityDays: 30,
  /** Default sales-order payment plan (percent of grand total). */
  defaultMilestones: [
    { kind: "ADVANCE", label: "Advance with PO", percent: 30, dueDays: 0 },
    { kind: "BEFORE_DISPATCH", label: "Before dispatch", percent: 60, dueDays: null },
    { kind: "AFTER_COMMISSIONING", label: "After commissioning", percent: 10, dueDays: 30 },
  ],
  /** Service SLA in hours by priority (an AMC may promise a faster response). */
  slaHours: {
    CRITICAL: { response: 4, resolution: 24 },
    HIGH: { response: 12, resolution: 48 },
    NORMAL: { response: 24, resolution: 72 },
    LOW: { response: 48, resolution: 120 },
  } satisfies SlaHours,
  /** Rental: GST SAC and rate for leasing machinery with or without operator. */
  rentalSac: "997319",
  /** Machines with a booking inside this many days show as Reserved on the fleet board. */
  reserveHorizonDays: 14,
  /** A machine with no rent for this many days is flagged idle. */
  idleFlagDays: 30,
  /** AMC: raise the visit's service call this many days before it is due. */
  amcCallLeadDays: 7,
  /** AMC: draft the renewal quotation this many days before expiry. */
  amcRenewalDays: 30,
  /** Rental returns due within this many days appear on Today. */
  returnDueDays: 7,
} as const;

export const DOC_MODULE: Record<string, string> = {
  LEAD: "sell.lead",
  QTN: "sell.quotation",
  CPO: "sell.customer-po",
  PI: "sell.proforma",
  SO: "sell.sales-order",
  TI: "money.invoice",
  CN: "money.invoice",
};

/** Permission module of a document; invoices follow the business line they bill. */
export function docModule(docType: string, kind?: string | null): string {
  if (docType === "TI") return kind === "RENTAL" ? "rent.billing" : kind === "SERVICE" ? "serve.call" : "money.invoice";
  return DOC_MODULE[docType] ?? "home";
}

export const DOC_ROUTE: Record<string, string> = {
  LEAD: "/sell/leads",
  QTN: "/sell/quotations",
  CPO: "/sell/customer-pos",
  PI: "/sell/proforma",
  SO: "/sell/sales-orders",
  TI: "/money/invoices",
  RC: "/rent/contracts",
  SC: "/serve/calls",
  AMC: "/serve/amc",
  LAB: "/serve/lab",
  CN: "/money/credit-notes",
  WO: "/make/work-orders",
  TC: "/make/qc",
  IND: "/buy/indents",
  RFQ: "/buy/rfqs",
  PO: "/buy/purchase-orders",
  GRN: "/buy/grn",
  BILL: "/buy/bills",
  RCPT: "/money/receipts",
  PAY: "/money/payments",
};

export const DOC_LABEL: Record<string, string> = {
  LEAD: "Lead",
  QTN: "Quotation",
  CPO: "Customer PO",
  PI: "Proforma invoice",
  SO: "Sales order",
  TI: "Tax invoice",
  RC: "Rental contract",
  SC: "Service call",
  AMC: "AMC contract",
  LAB: "Lab report",
  CN: "Credit note",
  WO: "Work order",
  TC: "Test certificate",
  IND: "Indent",
  RFQ: "Request for quote",
  PO: "Purchase order",
  GRN: "Goods receipt",
  BILL: "Purchase bill",
  RCPT: "Receipt",
  PAY: "Vendor payment",
};

export const KIND_LABEL: Record<string, string> = { MACHINE: "Machine sale", SERVICE: "Service", RENTAL: "Rental" };
