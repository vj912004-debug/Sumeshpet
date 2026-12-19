import { z } from "zod";

const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDate = isoDate.optional().or(z.literal("")).nullable();
const optText = z.string().trim().optional().nullable();
const optInt = z.union([z.coerce.number().int().min(0), z.literal("")]).optional().nullable().transform((v) => (v === "" || v == null ? null : v));

export const machineSchema = z.object({
  id: z.string().optional(),
  code: z.string().trim().toUpperCase().min(2, "Asset tag is required").max(20),
  serialNo: z.string().trim().min(2, "Serial number is required"),
  name: z.string().trim().min(3, "Name is required"),
  itemId: z.string().optional().nullable(),
  capacityLph: optInt,
  stages: optInt,
  mounting: optText,
  yearOfMfg: optInt,
  purchaseDate: optDate,
  purchaseCost: money.optional().default("0"),
  location: z.string().trim().default("Rental yard"),
  hourMeter: z.string().trim().regex(/^\d+(\.\d)?$/, "Hours like 1250 or 1250.5").default("0"),
  notes: optText,
});
export type MachineInput = z.input<typeof machineSchema>;

export const rateCardSchema = z.object({
  itemId: z.string().min(1),
  dayRate: money,
  weekRate: money,
  monthRate: money,
  floorMonthRate: money.default("0"),
  minDays: z.coerce.number().int().min(1).max(365),
  depositAmount: money.default("0"),
  operatorDayRate: money.default("0"),
  defaultBasis: z.enum(["DAY", "WEEK", "MONTH"]).default("MONTH"),
});
export type RateCardInput = z.input<typeof rateCardSchema>;

export const contractLineSchema = z.object({
  id: z.string().optional(),
  machineId: z.string().min(1, "Pick a machine"),
  rate: money,
  description: optText,
});

export const contractSchema = z
  .object({
    id: z.string().optional(),
    docDate: isoDate,
    customerId: z.string().min(1, "Pick a customer"),
    billingAddressId: z.string().min(1, "Pick a billing address"),
    siteAddressId: z.string().min(1, "Pick the site address"),
    contactId: z.string().optional().nullable(),
    customerPoNo: optText,
    customerPoDate: optDate,
    startDate: isoDate,
    endDate: isoDate,
    billingBasis: z.enum(["DAY", "WEEK", "MONTH"]).default("MONTH"),
    minDays: z.coerce.number().int().min(1).max(365).default(30),
    depositAmount: money.default("0"),
    transportCharges: money.default("0"),
    transportCost: money.default("0"),
    operatorRequired: z.boolean().default(false),
    operatorDayRate: money.default("0"),
    terms: optText,
    notes: optText,
    sourceQuoteId: z.string().optional().nullable(),
    lines: z.array(contractLineSchema).min(1, "Add at least one machine"),
  })
  .refine((c) => c.endDate >= c.startDate, { path: ["endDate"], message: "End date must be on or after the start date" })
  .refine((c) => new Set(c.lines.map((l) => l.machineId)).size === c.lines.length, { path: ["lines"], message: "The same machine is on two lines" });
export type ContractInput = z.input<typeof contractSchema>;

export const PRE_DISPATCH_CHECKS = [
  "Oil pump and vacuum pump run test done",
  "Heaters and thermostat checked",
  "Filter cartridges replaced",
  "Hoses, couplings and earthing cable packed",
  "Electrical panel and cables checked",
  "Operation manual and last test report packed",
];
export const RETURN_CHECKS = ["Machine runs; no leaks", "All hoses and accessories returned", "Panel and cables intact", "Hour meter noted"];

export const dispatchSchema = z.object({
  date: isoDate,
  lineIds: z.array(z.string()).min(1, "Pick at least one machine"),
  vehicleNo: z.string().trim().min(4, "Vehicle number is required"),
  transporter: optText,
  lrNo: optText,
  driverName: optText,
  driverPhone: optText,
  checklist: z.array(z.object({ label: z.string(), ok: z.boolean() })),
  notes: optText,
});
export type DispatchInput = z.input<typeof dispatchSchema>;

export const returnSchema = z.object({
  date: isoDate,
  vehicleNo: optText,
  transporter: optText,
  notes: optText,
  checklist: z.array(z.object({ label: z.string(), ok: z.boolean() })).default([]),
  lines: z
    .array(
      z.object({
        lineId: z.string(),
        hourMeter: z.string().trim().regex(/^\d+(\.\d)?$/).optional().or(z.literal("")).nullable(),
        condition: z.enum(["OK", "DAMAGED", "PARTS_MISSING"]).default("OK"),
        remarks: optText,
        repairEstimate: money.optional().or(z.literal("")).nullable(),
        chargeAmount: money.optional().or(z.literal("")).nullable(),
      }),
    )
    .min(1, "Pick at least one machine"),
});
export type ReturnInput = z.input<typeof returnSchema>;

export const extendSchema = z.object({
  newEndDate: isoDate,
  reason: z.string().trim().min(3, "Give a reason, e.g. customer PO amendment no."),
});

export const depositSchema = z.object({
  action: z.enum(["RECEIVE", "REFUND", "DEDUCT"]),
  amount: money,
  date: isoDate,
  ref: optText,
  damageIds: z.array(z.string()).optional(),
});

export const maintenanceSchema = z.object({
  machineId: z.string().min(1),
  kind: z.enum(["PREVENTIVE", "BREAKDOWN", "DAMAGE_REPAIR", "PRE_DISPATCH"]),
  fromDate: isoDate,
  toDate: isoDate,
  description: z.string().trim().min(3, "Describe the work"),
  contractId: z.string().optional().nullable(),
  atSite: z.boolean().default(false),
}).refine((m) => m.toDate >= m.fromDate, { path: ["toDate"], message: "End date must be on or after the start date" });

export const closeMaintenanceSchema = z.object({
  closedOn: isoDate,
  workDone: z.string().trim().min(3, "Describe what was done"),
  labourCost: money.default("0"),
  otherCost: money.default("0"),
  spares: z.array(z.object({ itemId: z.string().optional().nullable(), description: z.string().trim().min(1), qty: z.string().regex(/^\d+(\.\d{1,3})?$/), unitCost: money })).default([]),
});
