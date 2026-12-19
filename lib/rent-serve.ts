/**
 * Status machines and labels for Rent and Serve documents (pure).
 * Services call `assertTransition`; UIs read the labels and allowed actions.
 */
export const CONTRACT_STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", CONFIRMED: "Confirmed", ACTIVE: "On rent", CLOSED: "Closed", CANCELLED: "Cancelled" };
export const CONTRACT_LINE_LABEL: Record<string, string> = { BOOKED: "Booked", DISPATCHED: "On site", RETURNED: "Returned", CANCELLED: "Cancelled" };
export const MAINT_KIND_LABEL: Record<string, string> = { PREVENTIVE: "Preventive", BREAKDOWN: "Breakdown", DAMAGE_REPAIR: "Damage repair", PRE_DISPATCH: "Pre-dispatch check" };

export const CALL_STATUS_LABEL: Record<string, string> = { OPEN: "Open", SCHEDULED: "Scheduled", IN_PROGRESS: "In progress", COMPLETED: "Work done", CLOSED: "Closed", CANCELLED: "Cancelled" };
export const CALL_KIND_LABEL: Record<string, string> = {
  BREAKDOWN: "Breakdown / complaint", FILTRATION: "Oil filtration", DRY_OUT: "Transformer dry-out", OIL_TEST: "Oil testing", REPAIR: "Machine repair",
  COMMISSIONING: "Commissioning", AMC_VISIT: "AMC visit", INSPECTION: "Inspection",
};
export const CALL_SOURCE_LABEL: Record<string, string> = { PHONE: "Phone", EMAIL: "Email", WHATSAPP: "WhatsApp", QR: "QR on machine", PORTAL: "Customer portal", AMC: "AMC schedule", RENTAL: "Rental breakdown", WALKIN: "Walk-in" };
export const COVERAGE_LABEL: Record<string, string> = { WARRANTY: "Under warranty", AMC: "Under AMC", RENTAL: "Rental machine", CHARGEABLE: "Chargeable" };
export const VISIT_STATUS_LABEL: Record<string, string> = { PLANNED: "Planned", IN_PROGRESS: "On site", SUBMITTED: "Report submitted", VERIFIED: "Verified", CANCELLED: "Cancelled" };
export const AMC_STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", ACTIVE: "Active", EXPIRED: "Expired", RENEWED: "Renewed", CANCELLED: "Cancelled" };
export const AMC_VISIT_LABEL: Record<string, string> = { SCHEDULED: "Scheduled", CALL_RAISED: "Call raised", DONE: "Done", MISSED: "Missed", CANCELLED: "Cancelled" };
export const LAB_STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", ISSUED: "Issued", CANCELLED: "Cancelled" };
export const EXPENSE_STATUS_LABEL: Record<string, string> = { SUBMITTED: "Submitted", APPROVED: "Approved", REJECTED: "Rejected", PAID: "Paid" };
export const EXPENSE_KIND_LABEL: Record<string, string> = { TRAVEL: "Travel", STAY: "Stay", DA: "Daily allowance", LOCAL: "Local conveyance", OTHER: "Other" };
export const EQUIPMENT_KIND_LABEL: Record<string, string> = { TRANSFORMER: "Transformer", SUMESH_MACHINE: "Sumesh machine", OTHER: "Other" };

type Machine = Record<string, string[]>;
const CONTRACT: Machine = { DRAFT: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["ACTIVE", "CANCELLED"], ACTIVE: ["CLOSED"], CLOSED: [], CANCELLED: [] };
const CALL: Machine = { OPEN: ["SCHEDULED", "CANCELLED", "CLOSED"], SCHEDULED: ["IN_PROGRESS", "COMPLETED", "OPEN", "CANCELLED"], IN_PROGRESS: ["COMPLETED", "SCHEDULED"], COMPLETED: ["CLOSED", "SCHEDULED"], CLOSED: [], CANCELLED: [] };
const AMC: Machine = { DRAFT: ["ACTIVE", "CANCELLED"], ACTIVE: ["EXPIRED", "RENEWED", "CANCELLED"], EXPIRED: ["RENEWED"], RENEWED: [], CANCELLED: [] };
const MACHINES = { contract: { m: CONTRACT, l: CONTRACT_STATUS_LABEL, name: "rental contract" }, call: { m: CALL, l: CALL_STATUS_LABEL, name: "service call" }, amc: { m: AMC, l: AMC_STATUS_LABEL, name: "AMC contract" } };

export function canTransition(kind: keyof typeof MACHINES, from: string, to: string): boolean {
  return MACHINES[kind].m[from]?.includes(to) ?? false;
}
/** Throws a plain-language error when the move is not allowed. */
export function assertTransition(kind: keyof typeof MACHINES, from: string, to: string): void {
  if (!canTransition(kind, from, to)) {
    const { l, name } = MACHINES[kind];
    throw new Error(`A ${(l[from] ?? from).toLowerCase()} ${name} cannot be moved to ${(l[to] ?? to).toLowerCase()}.`);
  }
}

/** Coverage of a service call, decided from the equipment and contracts. */
export function coverageFor(opts: { warrantyUntil?: string | null; onDate: string; hasActiveAmc: boolean; isRentalMachine: boolean }): "WARRANTY" | "AMC" | "RENTAL" | "CHARGEABLE" {
  if (opts.isRentalMachine) return "RENTAL";
  if (opts.warrantyUntil && opts.warrantyUntil >= opts.onDate) return "WARRANTY";
  if (opts.hasActiveAmc) return "AMC";
  return "CHARGEABLE";
}
