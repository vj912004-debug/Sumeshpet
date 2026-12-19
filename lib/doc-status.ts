/**
 * Document status machine (pure). The server is the only caller allowed to
 * change status; UIs ask `availableActions` to decide which buttons to show.
 */
export const STATUSES = [
  "DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED", "LOST", "REVISED", "CLOSED", "CANCELLED",
] as const;
export type DocStatus = (typeof STATUSES)[number];

export const SALES_DOC_TYPES = ["QTN", "CPO", "PI", "SO", "TI", "CN"] as const;
export type SalesDocType = (typeof SALES_DOC_TYPES)[number];

export type DocAction = "submit" | "approve" | "reject" | "markSent" | "markLost" | "cancel" | "close" | "revise";

export const STATUS_LABEL: Record<DocStatus, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved",
  SENT: "Sent",
  PARTIALLY_CONVERTED: "Partially converted",
  CONVERTED: "Converted",
  LOST: "Lost",
  REVISED: "Revised",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

/** Labels differ by type: a customer PO is "Accepted", an SO is "Confirmed". */
export function statusLabel(docType: string, status: string): string {
  if (status === "APPROVED" && docType === "CPO") return "Accepted";
  if (status === "APPROVED" && docType === "SO") return "Confirmed";
  if (status === "APPROVED" && (docType === "TI" || docType === "CN")) return "Posted";
  return STATUS_LABEL[status as DocStatus] ?? status;
}

type Transition = { from: DocStatus[]; to: DocStatus | "AUTO" };

/** `AUTO` = decided by the approvals engine (PENDING_APPROVAL or APPROVED). */
const BASE: Record<DocAction, Transition> = {
  submit: { from: ["DRAFT"], to: "AUTO" },
  approve: { from: ["PENDING_APPROVAL"], to: "APPROVED" },
  reject: { from: ["PENDING_APPROVAL"], to: "DRAFT" },
  markSent: { from: ["APPROVED", "SENT"], to: "SENT" },
  markLost: { from: ["APPROVED", "SENT", "PENDING_APPROVAL", "DRAFT"], to: "LOST" },
  cancel: { from: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT"], to: "CANCELLED" },
  close: { from: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"], to: "CLOSED" },
  revise: { from: ["APPROVED", "SENT", "LOST"], to: "REVISED" },
};

/** Which actions exist for each document type. */
const ACTIONS_BY_TYPE: Record<SalesDocType, DocAction[]> = {
  QTN: ["submit", "approve", "reject", "markSent", "markLost", "cancel", "close", "revise"],
  CPO: ["submit", "approve", "reject", "cancel", "close"],
  PI: ["submit", "approve", "reject", "markSent", "cancel", "close"],
  SO: ["submit", "approve", "reject", "markSent", "cancel", "close"],
  // Tax invoice: post (submit) → send; cancel only within the IRN window, otherwise a credit note.
  TI: ["submit", "approve", "reject", "markSent", "cancel"],
  // Credit note against a posted invoice.
  CN: ["submit", "approve", "reject", "cancel"],
};

export function canDo(docType: SalesDocType, status: string, action: DocAction): boolean {
  if (!ACTIONS_BY_TYPE[docType].includes(action)) return false;
  return BASE[action].from.includes(status as DocStatus);
}

export function nextStatus(docType: SalesDocType, status: string, action: DocAction, needsApproval = false): DocStatus {
  if (!canDo(docType, status, action)) {
    throw new Error(`Cannot ${action} a ${docType} that is ${statusLabel(docType, status).toLowerCase()}.`);
  }
  const to = BASE[action].to;
  if (to === "AUTO") return needsApproval ? "PENDING_APPROVAL" : "APPROVED";
  return to;
}

export function availableActions(docType: SalesDocType, status: string): DocAction[] {
  return ACTIONS_BY_TYPE[docType].filter((a) => canDo(docType, status, a));
}

export const isEditable = (status: string) => status === "DRAFT";
export const isTerminal = (status: string) => ["CONVERTED", "LOST", "REVISED", "CLOSED", "CANCELLED"].includes(status);
