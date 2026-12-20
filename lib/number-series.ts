export type DocNoParts = {
  prefix: string;
  fy: string;
  branch?: string | null;
  seq: number;
  padding?: number;
};

export const DEFAULT_PATTERN = "{PREFIX}/{FY}/{SEQ}";

/**
 * Render a document number from a pattern.
 * formatDocNo("{PREFIX}/{FY}/{SEQ}", { prefix: "QTN", fy: "25-26", seq: 45 }) → "QTN/25-26/0045"
 */
export function formatDocNo(pattern: string, parts: DocNoParts): string {
  if (!Number.isInteger(parts.seq) || parts.seq < 1) {
    throw new Error(`Sequence must be a positive integer, got ${parts.seq}`);
  }
  const seq = String(parts.seq).padStart(parts.padding ?? 4, "0");
  const out = pattern
    .replaceAll("{PREFIX}", parts.prefix)
    .replaceAll("{FY}", parts.fy)
    .replaceAll("{BRANCH}", parts.branch ?? "")
    .replaceAll("{SEQ}", seq);
  // collapse separators left behind by an empty {BRANCH}
  return out.replace(/([/-])\1+/g, "$1").replace(/^[/-]|[/-]$/g, "");
}

/** Revision suffix: "QTN/25-26/0045" + 1 → "QTN/25-26/0045 R1" */
export function withRevision(docNo: string, revision: number): string {
  return revision > 0 ? `${docNo} R${revision}` : docNo;
}

/** Document types registered in Phase 0 (more are added per module). */
export const DOC_TYPES = {
  LEAD: { code: "LEAD", prefix: "LEAD", label: "Lead" },
  QTN: { code: "QTN", prefix: "QTN", label: "Quotation" },
  CPO: { code: "CPO", prefix: "CPO", label: "Customer PO" },
  PI: { code: "PI", prefix: "PI", label: "Proforma Invoice" },
  SO: { code: "SO", prefix: "SO", label: "Sales Order" },
  WO: { code: "WO", prefix: "WO", label: "Work Order" },
  PO: { code: "PO", prefix: "PO", label: "Purchase Order" },
  GRN: { code: "GRN", prefix: "GRN", label: "Goods Receipt" },
  TI: { code: "TI", prefix: "TI", label: "Tax Invoice" },
  DC: { code: "DC", prefix: "DC", label: "Delivery Challan" },
  RCPT: { code: "RCPT", prefix: "RCPT", label: "Receipt" },
  SC: { code: "SC", prefix: "SC", label: "Service Call" },
  RC: { code: "RC", prefix: "RC", label: "Rental Contract" },
  AMC: { code: "AMC", prefix: "AMC", label: "AMC Contract" },
  RDC: { code: "RDC", prefix: "RDC", label: "Rental Dispatch Challan" },
  RRC: { code: "RRC", prefix: "RRC", label: "Rental Return Challan" },
  MJ: { code: "MJ", prefix: "MJ", label: "Maintenance Job" },
  JC: { code: "JC", prefix: "JC", label: "Service Job Card" },
  SR: { code: "SR", prefix: "SR", label: "Site Report" },
  LAB: { code: "LAB", prefix: "LAB", label: "Lab Test Report" },
  EXP: { code: "EXP", prefix: "EXP", label: "Expense Claim" },
  IND: { code: "IND", prefix: "IND", label: "Purchase Indent" },
  RFQ: { code: "RFQ", prefix: "RFQ", label: "Request for Quotation" },
  BILL: { code: "BILL", prefix: "PB", label: "Purchase Bill" },
  MI: { code: "MI", prefix: "MI", label: "Material Issue" },
  MR: { code: "MR", prefix: "MR", label: "Material Return" },
  STR: { code: "STR", prefix: "STR", label: "Stock Transfer" },
  ADJ: { code: "ADJ", prefix: "ADJ", label: "Stock Adjustment" },
  GP: { code: "GP", prefix: "GP", label: "Gate Pass" },
  OP: { code: "OP", prefix: "OP", label: "Production Job Card" },
  QC: { code: "QC", prefix: "QC", label: "QC Inspection" },
  TC: { code: "TC", prefix: "TC", label: "Test Certificate" },
  CN: { code: "CN", prefix: "CN", label: "Credit Note" },
  PAY: { code: "PAY", prefix: "PAY", label: "Vendor Payment" },
  JV: { code: "JV", prefix: "JV", label: "Journal Voucher" },
  PR: { code: "PR", prefix: "PR", label: "Payroll Run" },
  TND: { code: "TND", prefix: "TND", label: "Tender" },
} as const;

export type DocTypeCode = keyof typeof DOC_TYPES;
