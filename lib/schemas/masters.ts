import { z } from "zod";
import { PAN_RE } from "@/lib/gstin";

const optText = z.string().trim().optional().nullable().or(z.literal(""));
const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter an amount, e.g. 150000");
const pincode = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Pincode must be 6 digits");

export const addressSchema = z.object({
  id: z.string().optional(),
  label: z.string().trim().min(1, "Label, e.g. Head office"),
  kind: z.enum(["BILLING", "SITE", "BOTH"]).default("BOTH"),
  gstin: z.string().trim().toUpperCase().optional().nullable().or(z.literal("")),
  line1: z.string().trim().min(3, "Address is required"),
  line2: optText,
  city: z.string().trim().min(2, "City is required"),
  state: z.string().trim().min(2),
  stateCode: z.string().length(2, "Pick a state"),
  pincode,
  isDefaultBilling: z.boolean().default(false),
  isDefaultShipping: z.boolean().default(false),
});

export const contactSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Name is required"),
  designation: optText,
  phone: optText,
  email: z.email("Enter a valid email").optional().nullable().or(z.literal("")),
  isPrimary: z.boolean().default(false),
});

export const CUSTOMER_TYPES = ["UTILITY", "OEM", "EPC", "INDUSTRIAL", "DEALER", "OTHER"] as const;
export const CUSTOMER_TYPE_LABEL: Record<string, string> = { UTILITY: "Power utility", OEM: "Transformer OEM", EPC: "EPC contractor", INDUSTRIAL: "Industrial plant", DEALER: "Dealer", OTHER: "Other" };

export const customerSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Customer name is required"),
  type: z.enum(CUSTOMER_TYPES),
  pan: z.string().trim().toUpperCase().regex(PAN_RE, "PAN format is ABCDE1234F").optional().nullable().or(z.literal("")),
  phone: optText,
  email: z.email("Enter a valid email").optional().nullable().or(z.literal("")),
  website: optText,
  paymentTermsDays: z.coerce.number().int().min(0).max(365),
  creditLimit: money.default("0"),
  openingBalance: money.default("0"),
  priceListId: optText,
  salespersonId: optText,
  notes: optText,
  addresses: z.array(addressSchema).min(1, "Add at least one address"),
  contacts: z.array(contactSchema).default([]),
  /** set after the user has seen and accepted a possible-duplicate warning */
  confirmDuplicate: z.boolean().optional(),
});
export type CustomerInput = z.input<typeof customerSchema>;

export const ITEM_TYPES = ["FINISHED", "OPTION", "SPARE", "CONSUMABLE", "BOUGHT_OUT", "RAW", "SERVICE", "RENTAL"] as const;
export const ITEM_TYPE_LABEL: Record<string, string> = { FINISHED: "Finished machine", OPTION: "Machine option", SPARE: "Spare", CONSUMABLE: "Consumable", BOUGHT_OUT: "Bought-out", RAW: "Raw material", SERVICE: "Service", RENTAL: "Rental" };

export const itemSchema = z.object({
  id: z.string().optional(),
  code: z.string().trim().toUpperCase().min(2, "Code is required").max(30).regex(/^[A-Z0-9][A-Z0-9-_/.]*$/, "Capitals, digits and - _ / . only"),
  name: z.string().trim().min(2, "Name is required"),
  description: optText,
  type: z.enum(ITEM_TYPES),
  hsnSac: z.string().trim().regex(/^\d{4,8}$/, "HSN/SAC is 4–8 digits"),
  taxRateId: z.string().min(1, "Pick a GST rate"),
  uomId: z.string().min(1, "Pick a unit"),
  reorderLevel: z.string().trim().regex(/^\d*(\.\d{1,3})?$/).optional().nullable().or(z.literal("")),
  standardCost: money.default("0"),
  salePrice: money.default("0"),
  floorPrice: money.default("0"),
  capacityLph: z.coerce.number().int().positive().optional().nullable().or(z.literal("")),
  stages: z.coerce.number().int().min(1).max(3).optional().nullable().or(z.literal("")),
  mounting: optText,
  optionGroup: optText,
  isConfigurable: z.boolean().default(false),
  /** price-list rates: { priceListId: rate } */
  prices: z.record(z.string(), z.string()).default({}),
});
export type ItemInput = z.input<typeof itemSchema>;

export const vendorSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Vendor name is required"),
  gstin: z.string().trim().toUpperCase().optional().nullable().or(z.literal("")),
  pan: z.string().trim().toUpperCase().regex(PAN_RE, "PAN format is ABCDE1234F").optional().nullable().or(z.literal("")),
  line1: optText,
  city: optText,
  state: optText,
  stateCode: optText,
  pincode: pincode.optional().nullable().or(z.literal("")),
  phone: optText,
  email: z.email("Enter a valid email").optional().nullable().or(z.literal("")),
  tdsSection: optText,
  paymentTermsDays: z.coerce.number().int().min(0).max(365),
  rating: z.coerce.number().int().min(1).max(5).optional().nullable().or(z.literal("")),
  itemsSupplied: optText,
  confirmDuplicate: z.boolean().optional(),
});
export type VendorInput = z.input<typeof vendorSchema>;
