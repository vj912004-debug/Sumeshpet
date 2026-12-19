import { z } from "zod";

const money = z.string().trim().regex(/^-?\d+(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");
const qty = z.string().trim().regex(/^\d+(\.\d{1,3})?$/, "Enter a quantity like 1 or 2.5");
const pct = z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$|^100$/, "0–100");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDate = isoDate.optional().or(z.literal("")).nullable();
const optText = z.string().trim().optional().nullable();

export const docLineSchema = z.object({
  id: z.string().optional(),
  itemId: z.string().optional().nullable(),
  description: z.string().trim().min(1, "Description is required"),
  hsnSac: z.string().trim().regex(/^\d{4,8}$/, "HSN/SAC is 4–8 digits"),
  uomCode: z.string().trim().min(1),
  qty,
  rate: money,
  discountPct: pct.default("0"),
  taxRatePct: pct,
  sourceLineId: z.string().optional().nullable(),
  // rental billing details (kept as-is when an invoice draft is edited)
  rentalLineId: z.string().optional().nullable(),
  periodFrom: optDate,
  periodTo: optDate,
  billingNote: optText,
  chargeKind: optText,
});

export const salesDocSchema = z.object({
  id: z.string().optional(),
  docType: z.enum(["QTN", "CPO", "PI", "SO", "TI", "CN"]),
  kind: z.enum(["MACHINE", "SERVICE", "RENTAL"]).default("MACHINE"),
  docDate: isoDate,
  customerId: z.string().min(1, "Pick a customer"),
  billingAddressId: z.string().min(1, "Pick a billing address"),
  shippingAddressId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  reverseCharge: z.boolean().default(false),
  validUntil: optDate,
  customerPoNo: optText,
  customerPoDate: optDate,
  deliveryDate: optDate,
  subject: optText,
  paymentTerms: optText,
  deliveryTerms: optText,
  warrantyTerms: optText,
  otherTerms: optText,
  notes: optText,
  internalNotes: optText,
  lines: z.array(docLineSchema).min(1, "Add at least one line"),
});
export type SalesDocInput = z.input<typeof salesDocSchema>;
export type DocLineInput = z.input<typeof docLineSchema>;

export const milestoneSchema = z.object({
  kind: z.string(),
  label: z.string().trim().min(1),
  percent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/),
  dueDays: z.coerce.number().int().min(0).nullable().optional(),
});

export const leadSchema = z.object({
  id: z.string().optional(),
  docDate: isoDate,
  source: z.string().min(1),
  kind: z.enum(["MACHINE", "SERVICE", "RENTAL"]),
  customerId: z.string().optional().nullable(),
  companyName: z.string().trim().min(2, "Company name is required"),
  contactName: optText,
  phone: optText,
  email: z.email("Enter a valid email").optional().or(z.literal("")).nullable(),
  city: optText,
  stateCode: optText,
  requirement: z.string().trim().min(3, "Describe the requirement"),
  estimatedValue: money.default("0"),
  ownerId: z.string().optional().nullable(),
  nextFollowUpAt: z.string().optional().nullable(),
});
export type LeadInput = z.input<typeof leadSchema>;
