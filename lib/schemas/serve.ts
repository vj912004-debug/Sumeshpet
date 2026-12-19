import { z } from "zod";

const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDate = isoDate.optional().or(z.literal("")).nullable();
const optText = z.string().trim().optional().nullable();
const optInt = z.union([z.coerce.number().int().min(0), z.literal("")]).optional().nullable().transform((v) => (v === "" || v == null ? null : v));
const reading = z.string().trim().regex(/^\d+(\.\d{1,4})?$/, "Number");

export const equipmentSchema = z.object({
  id: z.string().optional(),
  customerId: z.string().min(1, "Pick a customer"),
  siteAddressId: z.string().optional().nullable(),
  kind: z.enum(["TRANSFORMER", "SUMESH_MACHINE", "OTHER"]),
  name: z.string().trim().min(2, "Name is required, e.g. T1 · 50 MVA 132/33 kV"),
  serialNo: optText,
  make: optText,
  ratingKva: optInt,
  voltageClass: optText,
  oilQtyLtr: optInt,
  yearOfMfg: optInt,
  itemId: z.string().optional().nullable(),
  commissionedOn: optDate,
  warrantyUntil: optDate,
});
export type EquipmentInput = z.input<typeof equipmentSchema>;

export const technicianSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2),
  phone: optText,
  userId: z.string().optional().nullable(),
  skills: z.array(z.string()).default([]),
  baseCity: z.string().trim().min(2),
  dayRate: money.default("0"),
});
export type TechnicianInput = z.input<typeof technicianSchema>;

export const callSchema = z.object({
  id: z.string().optional(),
  customerId: z.string().min(1, "Pick a customer"),
  siteAddressId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  contactPhone: optText,
  equipmentId: z.string().optional().nullable(),
  rentalMachineId: z.string().optional().nullable(),
  kind: z.enum(["BREAKDOWN", "FILTRATION", "DRY_OUT", "OIL_TEST", "REPAIR", "COMMISSIONING", "AMC_VISIT", "INSPECTION"]),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]).default("NORMAL"),
  source: z.enum(["PHONE", "EMAIL", "WHATSAPP", "QR", "PORTAL", "AMC", "RENTAL", "WALKIN"]).default("PHONE"),
  description: z.string().trim().min(5, "Describe the problem or the work requested"),
  reportedBy: optText,
});
export type CallInput = z.input<typeof callSchema>;

export const visitSchema = z.object({
  plannedDate: isoDate,
  plannedDays: z.coerce.number().int().min(1).max(60).default(1),
  leadTechnicianId: z.string().min(1, "Pick the lead technician"),
  technicianIds: z.array(z.string()).default([]),
  kit: z.array(z.object({ itemId: z.string().optional().nullable(), description: z.string().trim().min(1), qty: z.string().regex(/^\d+(\.\d{1,3})?$/), returnedQty: z.string().optional().default("0") })).default([]),
  instructions: optText,
  allowOverlap: z.boolean().default(false),
});
export type VisitInput = z.input<typeof visitSchema>;

export const readingSchema = z.object({
  equipmentId: z.string().min(1),
  stage: z.enum(["BEFORE", "AFTER", "ROUTINE", "LAB"]),
  takenAt: z.string().min(10),
  values: z.record(z.string(), reading.or(z.literal(""))),
});

/** What the technician app sends (online or from the offline outbox). */
export const siteReportSchema = z.object({
  clientId: z.string().min(8).max(64),
  visitId: z.string().min(1),
  arrivedAt: z.string().min(10),
  completedAt: z.string().min(10),
  arrivalLat: z.number().min(-90).max(90).optional().nullable(),
  arrivalLng: z.number().min(-180).max(180).optional().nullable(),
  hoursWorked: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, "Hours like 6 or 6.5"),
  workDone: z.string().trim().min(5, "Describe the work done"),
  oilProcessedLtr: optInt,
  checklist: z.array(z.object({ label: z.string(), done: z.boolean() })).default([]),
  readings: z.array(readingSchema).default([]),
  customerRemarks: optText,
  signedByName: optText,
  /** data URLs (image/jpeg or image/png) */
  signature: z.string().startsWith("data:image/").max(600_000).optional().nullable(),
  photos: z.array(z.object({ name: z.string().max(120), dataUrl: z.string().startsWith("data:image/").max(2_500_000) })).max(8).default([]),
  expenses: z.array(z.object({ kind: z.enum(["TRAVEL", "STAY", "DA", "LOCAL", "OTHER"]), description: z.string().trim().min(1), amount: money })).default([]),
});
export type SiteReportInput = z.input<typeof siteReportSchema>;

export const labReportSchema = z.object({
  id: z.string().optional(),
  docDate: isoDate,
  customerId: z.string().min(1, "Pick a customer"),
  equipmentId: z.string().optional().nullable(),
  callId: z.string().optional().nullable(),
  sampleNo: z.string().trim().min(1, "Sample number is required"),
  sampledAt: isoDate,
  receivedAt: isoDate,
  sampledBy: optText,
  samplePoint: optText,
  values: z.record(z.string(), reading.or(z.literal(""))),
  remarks: optText,
  testedByName: optText,
}).refine((l) => l.receivedAt >= l.sampledAt, { path: ["receivedAt"], message: "Received date is before the sampling date" });
export type LabReportInput = z.input<typeof labReportSchema>;

export const amcSchema = z.object({
  id: z.string().optional(),
  docDate: isoDate,
  customerId: z.string().min(1, "Pick a customer"),
  billingAddressId: z.string().min(1, "Pick a billing address"),
  siteAddressId: z.string().min(1, "Pick the site"),
  customerPoNo: optText,
  startDate: isoDate,
  endDate: isoDate,
  visitsPerYear: z.coerce.number().int().min(1).max(52),
  scope: z.string().trim().min(10, "Describe the scope of the AMC"),
  value: money,
  taxRatePct: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/).default("18"),
  billingFrequency: z.enum(["UPFRONT", "HALF_YEARLY", "QUARTERLY", "MONTHLY"]),
  responseHours: z.coerce.number().int().min(1).max(240).default(24),
  equipmentIds: z.array(z.string()).default([]),
  sourceQuoteId: z.string().optional().nullable(),
  renewedFromId: z.string().optional().nullable(),
}).refine((a) => a.endDate > a.startDate, { path: ["endDate"], message: "End date must be after the start date" });
export type AmcInput = z.input<typeof amcSchema>;

export const expenseSchema = z.object({
  technicianId: z.string().min(1),
  claimDate: isoDate,
  visitId: z.string().optional().nullable(),
  note: optText,
  lines: z.array(z.object({ kind: z.enum(["TRAVEL", "STAY", "DA", "LOCAL", "OTHER"]), description: z.string().trim().min(1), amount: money })).min(1, "Add at least one expense"),
});
export type ExpenseInput = z.input<typeof expenseSchema>;

/** Site safety and work checklist shown in the technician wizard. */
export const SITE_CHECKS = [
  "Work permit / shutdown clearance received",
  "Earthing of plant and transformer checked",
  "Hoses and connections leak-free",
  "Oil sample taken before work",
  "Oil sample taken after work",
  "Site cleaned and oil spills removed",
];
