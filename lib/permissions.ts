import { ALL_NAV_ITEMS } from "./nav";

export const ACTIONS = ["view", "create", "edit", "approve", "cancel", "export"] as const;
export type Action = (typeof ACTIONS)[number];

/** All permission modules (derived from the nav registry, de-duplicated). */
export const MODULES: string[] = Array.from(new Set(ALL_NAV_ITEMS.map((i) => i.module)));

export type PermissionSet = {
  roleKey: string;
  grants: Set<string>; // "module:action"
  hidden: Set<string>; // "Entity.field"
};

export const OWNER_ROLE = "owner";

export function can(p: PermissionSet | null | undefined, module: string, action: Action = "view"): boolean {
  if (!p) return false;
  if (p.roleKey === OWNER_ROLE) return true;
  if (module === "home" && action === "view") return true;
  return p.grants.has(`${module}:${action}`);
}

export function isFieldHidden(p: PermissionSet | null | undefined, entity: string, field: string): boolean {
  if (!p || p.roleKey === OWNER_ROLE) return false;
  return p.hidden.has(`${entity}.${field}`);
}

/**
 * Remove hidden fields from an API payload (server-side enforcement of
 * field-level hiding). Works on objects and arrays of objects.
 */
export function stripHiddenFields<T>(p: PermissionSet | null | undefined, entity: string, data: T): T {
  if (!p || p.roleKey === OWNER_ROLE) return data;
  const prefix = `${entity}.`;
  const fields = [...p.hidden].filter((h) => h.startsWith(prefix)).map((h) => h.slice(prefix.length));
  if (fields.length === 0) return data;
  const strip = (o: unknown) => {
    if (!o || typeof o !== "object") return o;
    const copy = { ...(o as Record<string, unknown>) };
    for (const f of fields) delete copy[f];
    return copy;
  };
  return (Array.isArray(data) ? data.map(strip) : strip(data)) as T;
}

// ─── Default role templates (seeded; editable per company) ───────────────

type RoleTemplate = { key: string; name: string; description: string; grants: string[]; hidden: string[] };

const all = (prefix: string, actions: readonly Action[] = ACTIONS) =>
  MODULES.filter((m) => m === prefix || m.startsWith(prefix + ".")).flatMap((m) => actions.map((a) => `${m}:${a}`));

const viewOnly = (prefix: string) => all(prefix, ["view"]);
const work = (prefix: string) => all(prefix, ["view", "create", "edit", "export"]);

/** Cost & margin are hidden from roles that sell or deliver. */
const SALARY = "Employee.salary";
const COST_FIELDS = ["Item.standardCost", "Item.lastPurchaseRate", "SalesDocLine.unitCost", "SalesDocLine.marginPct", "SalesDoc.estimatedMargin", "RentalMachine.purchaseCost", "RentalContract.margin", "MaintenanceJob.cost", "Technician.dayRate", "WorkOrder.cost", "StockLedger.value", "PurchaseDocLine.rate", SALARY];

/** Sensitive fields that can be hidden per role (enforced in UI and API). */
export const SENSITIVE_FIELDS = [
  { entity: "Item", field: "standardCost", label: "Item standard cost" },
  { entity: "Item", field: "lastPurchaseRate", label: "Item last purchase rate" },
  { entity: "SalesDocLine", field: "unitCost", label: "Line cost (quotes, orders)" },
  { entity: "SalesDocLine", field: "marginPct", label: "Line margin %" },
  { entity: "SalesDoc", field: "estimatedMargin", label: "Document margin" },
  { entity: "RentalMachine", field: "purchaseCost", label: "Fleet machine purchase cost" },
  { entity: "RentalContract", field: "margin", label: "Rental contract P&L" },
  { entity: "MaintenanceJob", field: "cost", label: "Maintenance job cost" },
  { entity: "Technician", field: "dayRate", label: "Technician day cost" },
  { entity: "WorkOrder", field: "cost", label: "Work order job costing" },
  { entity: "StockLedger", field: "value", label: "Stock value and rates" },
  { entity: "PurchaseDocLine", field: "rate", label: "Purchase rates (POs, bills)" },
  { entity: "Employee", field: "salary", label: "Employee salary and payslips" },
];

export const ROLE_TEMPLATES: RoleTemplate[] = [
  { key: "owner", name: "Owner / Admin", description: "Full access to everything, including approvals and settings.", grants: [], hidden: [] },
  { key: "sales", name: "Sales", description: "Leads, quotes, customer POs, PIs, sales orders and tenders.", grants: [...work("sell"), ...work("master.customer"), ...viewOnly("master.item"), ...viewOnly("rent.fleet"), ...viewOnly("insights.reports")], hidden: COST_FIELDS },
  { key: "production", name: "Production", description: "Work orders, BOMs, job cards and MRP.", grants: [...all("make"), ...work("people.attendance"), ...viewOnly("people.employee"), ...work("buy.indent"), ...viewOnly("sell.sales-order"), ...viewOnly("buy.stock"), ...viewOnly("buy.po"), ...viewOnly("master.item")], hidden: [SALARY] },
  { key: "stores", name: "Stores", description: "GRN, stock, material issue and gate passes.", grants: [...work("buy.grn"), ...work("buy.stock"), ...viewOnly("buy.po"), ...viewOnly("make.work-order"), ...viewOnly("make.qc"), ...viewOnly("master.item")], hidden: ["SalesDocLine.marginPct", "SalesDoc.estimatedMargin", SALARY] },
  { key: "purchase", name: "Purchase", description: "Indents, RFQs, purchase orders and vendors.", grants: [...work("buy"), ...work("master.vendor"), ...work("master.item"), ...viewOnly("make.mrp")], hidden: ["SalesDocLine.marginPct", "SalesDoc.estimatedMargin", SALARY] },
  { key: "qc", name: "QC", description: "Incoming, in-process and final inspection, test certificates.", grants: [...all("make.qc"), ...viewOnly("buy.grn"), ...viewOnly("make.work-order")], hidden: COST_FIELDS },
  { key: "service_manager", name: "Service manager", description: "Service calls, technician scheduling, AMC and lab reports.", grants: [...all("serve"), ...work("people.attendance"), ...viewOnly("people.employee"), ...work("master.customer"), ...viewOnly("master.item"), ...viewOnly("rent.fleet"), ...viewOnly("money.invoice")], hidden: COST_FIELDS },
  { key: "technician", name: "Technician", description: "Assigned jobs, site reports, readings and expense claims (PWA).", grants: [...all("serve.site-report", ["view", "create", "edit"]), ...all("serve.expense", ["view", "create"]), ...viewOnly("serve.call"), ...viewOnly("serve.schedule"), ...viewOnly("serve.equipment"), ...viewOnly("serve.lab")], hidden: COST_FIELDS },
  { key: "rental_manager", name: "Rental manager", description: "Fleet, bookings, rental contracts and rental billing.", grants: [...all("rent"), ...work("people.attendance"), ...viewOnly("people.employee"), ...work("master.customer"), ...viewOnly("master.item"), ...viewOnly("serve.call"), ...viewOnly("money.invoice")], hidden: ["Item.standardCost", SALARY] },
  { key: "accounts", name: "Accounts", description: "Invoices, receipts, payments, banking and GST.", grants: [...all("money"), ...all("people"), ...viewOnly("sell"), ...viewOnly("buy"), ...viewOnly("rent"), ...viewOnly("insights")], hidden: [] },
  { key: "viewer", name: "Viewer", description: "Read-only access across modules; no cost or margin.", grants: MODULES.filter((m) => !m.startsWith("settings")).map((m) => `${m}:view`), hidden: COST_FIELDS },
];
