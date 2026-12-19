import { z } from "zod";

const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");
const qty = z.string().trim().regex(/^\d+(\.\d{1,3})?$/, "Enter a quantity like 1 or 2.5");
const pct = z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$|^100$/, "0–100");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDate = isoDate.optional().or(z.literal("")).nullable();
const optText = z.string().trim().optional().nullable();

export const purchaseLineSchema = z.object({
  itemId: z.string().optional().nullable(),
  description: z.string().trim().min(1, "Description is required"),
  hsnSac: z.string().trim().regex(/^\d{4,8}$/, "HSN/SAC is 4–8 digits"),
  uomCode: z.string().trim().min(1),
  qty,
  rate: money.default("0"),
  discountPct: pct.default("0"),
  taxRatePct: pct.default("18"),
  sourceLineId: z.string().optional().nullable(),
  acceptedQty: qty.optional().nullable().or(z.literal("")),
  rejectedQty: qty.optional().nullable().or(z.literal("")),
  requiredBy: optDate,
  workOrderId: z.string().optional().nullable(),
});

export const purchaseDocSchema = z.object({
  id: z.string().optional(),
  docType: z.enum(["IND", "RFQ", "PO", "GRN", "BILL"]),
  docDate: isoDate,
  vendorId: z.string().optional().nullable(),
  requiredBy: optDate,
  locationId: z.string().optional().nullable(),
  paymentTerms: optText,
  deliveryTerms: optText,
  rfqVendorIds: z.array(z.string()).default([]),
  vendorInvoiceNo: optText,
  vendorInvoiceDate: optDate,
  challanNo: optText,
  vehicleNo: optText,
  tdsSection: optText,
  costCentre: optText,
  notes: optText,
  source: z.enum(["MANUAL", "MRP", "REORDER"]).default("MANUAL"),
  workOrderId: z.string().optional().nullable(),
  lines: z.array(purchaseLineSchema).min(1, "Add at least one line"),
});
export type PurchaseDocInput = z.input<typeof purchaseDocSchema>;
export type PurchaseLineInput = z.input<typeof purchaseLineSchema>;
