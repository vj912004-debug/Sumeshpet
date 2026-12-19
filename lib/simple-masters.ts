import { z } from "zod";

/**
 * Config-driven small masters, edited through one generic screen.
 * Each entry: Prisma model, permission module, form fields and zod schema.
 */
export type FieldDef =
  | { name: string; label: string; type: "text" | "textarea" | "number"; required?: boolean; mono?: boolean; hint?: string }
  | { name: string; label: string; type: "select"; options: { value: string; label: string }[]; required?: boolean }
  | { name: string; label: string; type: "switch"; hint?: string };

export type SimpleMasterDef = {
  title: string;
  description: string;
  model: string;
  entity: string;
  module: string;
  path: string;
  labelField: string;
  uniqueField?: string;
  fields: FieldDef[];
  columns: { key: string; label: string; mono?: boolean; format?: "pct" | "inr" | "bool" | "options" }[];
  schema: z.ZodType;
};

const id = z.string().optional();
const roles = [
  { value: "owner", label: "Owner / Admin" },
  { value: "sales", label: "Sales" },
  { value: "accounts", label: "Accounts" },
  { value: "service_manager", label: "Service manager" },
  { value: "rental_manager", label: "Rental manager" },
  { value: "purchase", label: "Purchase" },
];

const DEFS = {
  uom: {
    title: "Units of measure", description: "Units used on items and document lines.", model: "uom", entity: "Uom", module: "settings.masters", path: "/settings/masters",
    labelField: "code", uniqueField: "code",
    fields: [
      { name: "code", label: "Code", type: "text", required: true, mono: true, hint: "e.g. NOS, SET, KG" },
      { name: "name", label: "Name", type: "text", required: true },
      { name: "decimals", label: "Decimals allowed", type: "number", hint: "0 for whole units, 3 for kg/litre" },
    ],
    columns: [{ key: "code", label: "Code", mono: true }, { key: "name", label: "Name" }, { key: "decimals", label: "Decimals" }],
    schema: z.object({ id, code: z.string().trim().toUpperCase().min(1).max(10), name: z.string().trim().min(1), decimals: z.coerce.number().int().min(0).max(3) }),
  },
  taxRate: {
    title: "GST rates", description: "Rates picked on items; lines inherit them.", model: "taxRate", entity: "TaxRate", module: "settings.masters", path: "/settings/masters",
    labelField: "name", uniqueField: "name",
    fields: [
      { name: "name", label: "Name", type: "text", required: true, hint: "e.g. GST 18%" },
      { name: "ratePct", label: "Rate %", type: "number", required: true },
    ],
    columns: [{ key: "name", label: "Name" }, { key: "ratePct", label: "Rate", format: "pct", mono: true }],
    schema: z.object({ id, name: z.string().trim().min(2), ratePct: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, "0–99.99") }),
  },
  location: {
    title: "Stock locations", description: "Factory store, finished goods, rental yard, site kits.", model: "location", entity: "Location", module: "settings.masters", path: "/settings/masters",
    labelField: "name", uniqueField: "code",
    fields: [
      { name: "code", label: "Code", type: "text", required: true, mono: true },
      { name: "name", label: "Name", type: "text", required: true },
      { name: "kind", label: "Kind", type: "select", required: true, options: [{ value: "STORE", label: "Store" }, { value: "FG", label: "Finished goods" }, { value: "RENTAL_YARD", label: "Rental yard" }, { value: "SITE_KIT", label: "Site kit" }, { value: "WIP", label: "Work in progress" }] },
      { name: "allowNegative", label: "Allow negative stock", type: "switch", hint: "Off is recommended" },
    ],
    columns: [{ key: "code", label: "Code", mono: true }, { key: "name", label: "Name" }, { key: "kind", label: "Kind", format: "options" }, { key: "allowNegative", label: "Negative", format: "bool" }],
    schema: z.object({ id, code: z.string().trim().toUpperCase().min(1).max(12), name: z.string().trim().min(2), kind: z.string(), allowNegative: z.boolean().default(false) }),
  },
  priceList: {
    title: "Price lists", description: "Sale price lists. A customer can be assigned one; rates are set on each item.", model: "priceList", entity: "PriceList", module: "settings.masters", path: "/settings/masters",
    labelField: "name", uniqueField: "name",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      { name: "isDefault", label: "Default price list", type: "switch" },
    ],
    columns: [{ key: "name", label: "Name" }, { key: "isDefault", label: "Default", format: "bool" }],
    schema: z.object({ id, name: z.string().trim().min(2), isDefault: z.boolean().default(false), kind: z.literal("SALE").default("SALE") }),
  },
  terms: {
    title: "Terms templates", description: "Payment, delivery and warranty text pulled into quotes, PIs and orders.", model: "termsTemplate", entity: "TermsTemplate", module: "settings.masters", path: "/settings/masters",
    labelField: "name",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      { name: "kind", label: "Kind", type: "select", required: true, options: [{ value: "PAYMENT", label: "Payment" }, { value: "DELIVERY", label: "Delivery" }, { value: "WARRANTY", label: "Warranty" }, { value: "GENERAL", label: "General" }, { value: "RENTAL", label: "Rental" }, { value: "AMC", label: "AMC" }] },
      { name: "body", label: "Text", type: "textarea", required: true },
      { name: "isDefault", label: "Default for this kind", type: "switch" },
    ],
    columns: [{ key: "name", label: "Name" }, { key: "kind", label: "Kind", format: "options" }, { key: "isDefault", label: "Default", format: "bool" }],
    schema: z.object({ id, name: z.string().trim().min(2), kind: z.string(), body: z.string().trim().min(3), isDefault: z.boolean().default(false) }),
  },
  approvalRule: {
    title: "Approval rules", description: "When a document needs approval before it can be sent or converted.", model: "approvalRule", entity: "ApprovalRule", module: "settings.approvals", path: "/settings/approvals",
    labelField: "name",
    fields: [
      { name: "name", label: "Rule name", type: "text", required: true },
      { name: "docType", label: "Document", type: "select", required: true, options: [{ value: "QTN", label: "Quotation" }, { value: "PI", label: "Proforma invoice" }, { value: "SO", label: "Sales order" }, { value: "CPO", label: "Customer PO" }] },
      { name: "metric", label: "Condition", type: "select", required: true, options: [{ value: "DISCOUNT_PCT", label: "Discount % above" }, { value: "GRAND_TOTAL", label: "Value above (₹)" }, { value: "CREDIT_LIMIT", label: "Customer credit limit exceeded" }, { value: "BELOW_FLOOR", label: "Rate below item floor price" }] },
      { name: "threshold", label: "Threshold", type: "number", hint: "% for discount, ₹ for value; ignored for credit limit / floor" },
      { name: "approverRoleKey", label: "Approver", type: "select", required: true, options: roles },
    ],
    columns: [{ key: "name", label: "Rule" }, { key: "docType", label: "Document", format: "options" }, { key: "metric", label: "Condition", format: "options" }, { key: "threshold", label: "Threshold", mono: true }, { key: "approverRoleKey", label: "Approver", format: "options" }],
    schema: z.object({ id, name: z.string().trim().min(2), docType: z.string(), metric: z.string(), threshold: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"), approverRoleKey: z.string() }),
  },
  oilTestParameter: {
    title: "Oil test parameters", description: "Tests on lab reports and site readings, with the warn and fail limits that flag a transformer.", model: "oilTestParameter", entity: "OilTestParameter", module: "settings.masters", path: "/settings/masters",
    labelField: "name", uniqueField: "code",
    fields: [
      { name: "code", label: "Code", type: "text", required: true, mono: true, hint: "e.g. BDV, PPM, TAND" },
      { name: "name", label: "Name", type: "text", required: true },
      { name: "unit", label: "Unit", type: "text", required: true, hint: "kV, ppm, mg KOH/g" },
      { name: "direction", label: "Good when", type: "select", required: true, options: [{ value: "MIN", label: "At or above the limit (e.g. BDV)" }, { value: "MAX", label: "At or below the limit (e.g. moisture)" }] },
      { name: "warnLimit", label: "Warn limit", type: "number", hint: "Optional early warning" },
      { name: "failLimit", label: "Fail limit", type: "number" },
      { name: "sortOrder", label: "Order", type: "number" },
    ],
    columns: [{ key: "code", label: "Code", mono: true }, { key: "name", label: "Name" }, { key: "unit", label: "Unit" }, { key: "direction", label: "Good when", format: "options" }, { key: "warnLimit", label: "Warn", mono: true }, { key: "failLimit", label: "Fail", mono: true }],
    schema: z.object({
      id, code: z.string().trim().toUpperCase().min(2).max(10), name: z.string().trim().min(2), unit: z.string().trim().min(1), direction: z.enum(["MIN", "MAX"]),
      warnLimit: z.union([z.literal(""), z.null(), z.string().regex(/^\d+(\.\d{1,4})?$/)]).transform((v) => (v ? v : null)).optional(),
      failLimit: z.string().regex(/^\d+(\.\d{1,4})?$/, "Enter a number"), sortOrder: z.coerce.number().int().default(0),
    }),
  },
} satisfies Record<string, SimpleMasterDef>;

export type SimpleMasterKey = keyof typeof DEFS;
export const SIMPLE_MASTERS: Record<SimpleMasterKey, SimpleMasterDef> = DEFS;
