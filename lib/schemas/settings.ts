import { z } from "zod";
import { PAN_RE } from "@/lib/gstin";

/** Shared zod schemas — used by react-hook-form on the client and server actions. */

export const companySchema = z.object({
  legalName: z.string().trim().min(2, "Legal name is required."),
  tradeName: z.string().trim().optional().or(z.literal("")),
  gstin: z.string().trim().toUpperCase().length(15, "GSTIN must be 15 characters."),
  pan: z.string().trim().toUpperCase().regex(PAN_RE, "PAN format is ABCDE1234F."),
  stateCode: z.string().length(2),
  addressLine1: z.string().trim().min(3, "Address is required."),
  addressLine2: z.string().trim().optional().or(z.literal("")),
  city: z.string().trim().min(2, "City is required."),
  state: z.string().trim().min(2),
  pincode: z.string().regex(/^[1-9][0-9]{5}$/, "Pincode must be 6 digits."),
  phone: z.string().trim().optional().or(z.literal("")),
  email: z.email("Enter a valid email.").optional().or(z.literal("")),
  website: z.string().trim().optional().or(z.literal("")),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name is required."),
  email: z.email("Enter a valid email."),
  phone: z.string().trim().regex(/^(\+91[- ]?)?[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number.").optional().or(z.literal("")),
  roleId: z.string().min(1, "Pick a role."),
  branchId: z.string().optional().or(z.literal("")),
  password: z.string().min(8, "At least 8 characters."),
});

export const numberSeriesSchema = z.object({
  id: z.string(),
  prefix: z.string().trim().min(1, "Prefix is required.").max(10).regex(/^[A-Z0-9-]+$/, "Use capitals, digits or hyphen."),
  pattern: z.string().trim().refine((p) => p.includes("{SEQ}"), "Pattern must contain {SEQ}."),
  padding: z.coerce.number().int().min(1).max(8),
  lastValue: z.coerce.number().int().min(0, "Cannot be negative."),
});

export const loginSchema = z.object({
  email: z.email("Enter a valid email."),
  password: z.string().min(1, "Enter your password."),
});
