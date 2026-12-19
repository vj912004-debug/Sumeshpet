import type { ServicePosRule } from "./tax";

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
} as const;

export const DOC_MODULE: Record<string, string> = {
  LEAD: "sell.lead",
  QTN: "sell.quotation",
  CPO: "sell.customer-po",
  PI: "sell.proforma",
  SO: "sell.sales-order",
};

export const DOC_ROUTE: Record<string, string> = {
  LEAD: "/sell/leads",
  QTN: "/sell/quotations",
  CPO: "/sell/customer-pos",
  PI: "/sell/proforma",
  SO: "/sell/sales-orders",
};

export const DOC_LABEL: Record<string, string> = {
  LEAD: "Lead",
  QTN: "Quotation",
  CPO: "Customer PO",
  PI: "Proforma invoice",
  SO: "Sales order",
};

export const KIND_LABEL: Record<string, string> = { MACHINE: "Machine sale", SERVICE: "Service", RENTAL: "Rental" };
