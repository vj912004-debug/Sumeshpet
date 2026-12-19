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
const COST_FIELDS = ["Item.standardCost", "Item.lastPurchaseRate", "QuotationLine.unitCost", "QuotationLine.marginPct", "SalesOrder.estimatedMargin"];

export const ROLE_TEMPLATES: RoleTemplate[] = [
  { key: "owner", name: "Owner / Admin", description: "Full access to everything, including approvals and settings.", grants: [], hidden: [] },
  { key: "sales", name: "Sales", description: "Leads, quotes, customer POs, PIs and sales orders.", grants: [...work("sell"), ...work("master.customer"), ...viewOnly("master.item"), ...viewOnly("rent.fleet"), ...viewOnly("insights.reports")], hidden: COST_FIELDS },
  { key: "production", name: "Production", description: "Work orders, BOMs, job cards and MRP.", grants: [...work("make"), ...viewOnly("sell.sales-order"), ...viewOnly("buy.stock"), ...viewOnly("master.item")], hidden: [] },
  { key: "stores", name: "Stores", description: "GRN, stock, material issue and gate passes.", grants: [...work("buy.grn"), ...work("buy.stock"), ...viewOnly("buy.po"), ...viewOnly("master.item")], hidden: ["QuotationLine.marginPct", "SalesOrder.estimatedMargin"] },
  { key: "purchase", name: "Purchase", description: "Indents, RFQs, purchase orders and vendors.", grants: [...work("buy"), ...work("master.vendor"), ...work("master.item"), ...viewOnly("make.mrp")], hidden: ["QuotationLine.marginPct", "SalesOrder.estimatedMargin"] },
  { key: "qc", name: "QC", description: "Incoming, in-process and final inspection, test certificates.", grants: [...work("make.qc"), ...viewOnly("buy.grn"), ...viewOnly("make.work-order")], hidden: COST_FIELDS },
  { key: "service_manager", name: "Service manager", description: "Service calls, technician scheduling, AMC and lab reports.", grants: [...all("serve"), ...viewOnly("master.customer"), ...viewOnly("rent.fleet")], hidden: COST_FIELDS },
  { key: "technician", name: "Technician", description: "Assigned jobs, site reports, readings and expense claims (PWA).", grants: [...all("serve.site-report", ["view", "create", "edit"]), ...viewOnly("serve.call"), ...viewOnly("serve.schedule")], hidden: COST_FIELDS },
  { key: "rental_manager", name: "Rental manager", description: "Fleet, bookings, rental contracts and rental billing.", grants: [...all("rent"), ...viewOnly("master.customer"), ...viewOnly("serve.call")], hidden: ["Item.standardCost"] },
  { key: "accounts", name: "Accounts", description: "Invoices, receipts, payments, banking and GST.", grants: [...all("money"), ...viewOnly("sell"), ...viewOnly("buy"), ...viewOnly("rent"), ...viewOnly("insights")], hidden: [] },
  { key: "viewer", name: "Viewer", description: "Read-only access across modules; no cost or margin.", grants: MODULES.filter((m) => !m.startsWith("settings")).map((m) => `${m}:view`), hidden: COST_FIELDS },
];
