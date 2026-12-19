"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { prisma } from "../db";
import { requirePermission } from "../session";
import { writeAudit } from "../audit";
import { validateGstin } from "@/lib/gstin";
import { ACTIONS, OWNER_ROLE } from "@/lib/permissions";
import { companySchema, createUserSchema, numberSeriesSchema } from "@/lib/schemas/settings";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };

function zodErrors(e: z.ZodError): ActionResult {
  const fieldErrors: Record<string, string> = {};
  for (const i of e.issues) fieldErrors[i.path.join(".")] = i.message;
  return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
}

// ── Company ──────────────────────────────────────────────
export async function updateCompany(input: z.input<typeof companySchema>): Promise<ActionResult> {
  const user = await requirePermission("settings.company", "edit");
  const parsed = companySchema.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const g = validateGstin(parsed.data.gstin);
  if (!g.valid) return { ok: false, error: g.error, fieldErrors: { gstin: g.error } };
  if (g.stateCode !== parsed.data.stateCode) {
    const msg = `GSTIN state code ${g.stateCode} does not match the company state (${parsed.data.stateCode}).`;
    return { ok: false, error: msg, fieldErrors: { gstin: msg } };
  }
  if (g.pan !== parsed.data.pan) {
    return { ok: false, error: "PAN does not match characters 3–12 of the GSTIN.", fieldErrors: { pan: "PAN does not match the GSTIN." } };
  }
  const before = await prisma.company.findUniqueOrThrow({ where: { id: user.companyId } });
  const after = await prisma.company.update({ where: { id: user.companyId }, data: { ...parsed.data, updatedById: user.id } });
  await writeAudit({ companyId: user.companyId, user, action: "update", entity: "Company", entityId: after.id, label: after.legalName, before, after });
  revalidatePath("/settings/company");
  return { ok: true };
}

// ── Users ────────────────────────────────────────────────
export async function createUser(input: z.input<typeof createUserSchema>): Promise<ActionResult<{ id: string }>> {
  const actor = await requirePermission("settings.users", "create");
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const { name, email, phone, roleId, branchId, password } = parsed.data;
  const exists = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (exists) return { ok: false, error: "A user with this email already exists.", fieldErrors: { email: "Already in use." } };
  const role = await prisma.role.findFirst({ where: { id: roleId, companyId: actor.companyId } });
  if (!role) return { ok: false, error: "Role not found.", fieldErrors: { roleId: "Pick a role." } };
  if (role.key === OWNER_ROLE && actor.roleKey !== OWNER_ROLE) return { ok: false, error: "Only an owner can create another owner." };

  const hash = await hashPassword(password);
  const created = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { name, email: email.toLowerCase(), phone: phone || null, roleId, branchId: branchId || null, companyId: actor.companyId, emailVerified: true, createdById: actor.id },
    });
    await tx.account.create({ data: { userId: u.id, accountId: u.id, providerId: "credential", password: hash } });
    await writeAudit({ companyId: actor.companyId, user: actor, action: "create", entity: "User", entityId: u.id, label: u.name, after: { name, email, phone, role: role.name } }, tx);
    return u;
  });
  revalidatePath("/settings/users");
  return { ok: true, data: { id: created.id } };
}

const updateUserSchema = z.object({ id: z.string(), roleId: z.string().optional(), isActive: z.boolean().optional(), branchId: z.string().nullable().optional() });

export async function updateUser(input: z.input<typeof updateUserSchema>): Promise<ActionResult> {
  const actor = await requirePermission("settings.users", "edit");
  const { id, ...data } = updateUserSchema.parse(input);
  const before = await prisma.user.findFirst({ where: { id, companyId: actor.companyId }, include: { role: true } });
  if (!before) return { ok: false, error: "User not found." };
  if (id === actor.id && data.isActive === false) return { ok: false, error: "You cannot deactivate yourself." };
  if (id === actor.id && data.roleId && data.roleId !== before.roleId) return { ok: false, error: "You cannot change your own role." };
  if (data.roleId) {
    const role = await prisma.role.findFirst({ where: { id: data.roleId, companyId: actor.companyId } });
    if (!role) return { ok: false, error: "Role not found." };
    if ((role.key === OWNER_ROLE || before.role?.key === OWNER_ROLE) && actor.roleKey !== OWNER_ROLE) return { ok: false, error: "Only an owner can change owner access." };
  }
  const after = await prisma.user.update({ where: { id }, data: { ...data, updatedById: actor.id }, include: { role: true } });
  if (data.isActive === false) await prisma.session.deleteMany({ where: { userId: id } }); // sign out everywhere
  const snap = (u: typeof before) => ({ name: u.name, role: u.role?.name ?? null, isActive: u.isActive, branchId: u.branchId });
  await writeAudit({ companyId: actor.companyId, user: actor, action: data.isActive !== undefined ? "status" : "update", entity: "User", entityId: id, label: after.name, before: snap(before), after: snap(after) });
  revalidatePath("/settings/users");
  return { ok: true };
}

// ── Roles & permissions ──────────────────────────────────
const toggleSchema = z.object({ roleId: z.string(), module: z.string(), action: z.enum(ACTIONS), allowed: z.boolean() });

export async function togglePermission(input: z.input<typeof toggleSchema>): Promise<ActionResult> {
  const actor = await requirePermission("settings.roles", "edit");
  const { roleId, module, action, allowed } = toggleSchema.parse(input);
  const role = await prisma.role.findFirst({ where: { id: roleId, companyId: actor.companyId } });
  if (!role) return { ok: false, error: "Role not found." };
  if (role.key === OWNER_ROLE) return { ok: false, error: "Owner always has full access." };
  if (allowed) {
    await prisma.permission.upsert({ where: { roleId_module_action: { roleId, module, action } }, create: { roleId, module, action }, update: {} });
  } else {
    await prisma.permission.deleteMany({ where: { roleId, module, action } });
  }
  await writeAudit({ companyId: actor.companyId, user: actor, action: "update", entity: "Role", entityId: roleId, label: role.name, before: { [`${module}:${action}`]: !allowed }, after: { [`${module}:${action}`]: allowed } });
  revalidatePath("/settings/roles");
  return { ok: true };
}

const hiddenSchema = z.object({ roleId: z.string(), entity: z.string(), field: z.string(), hidden: z.boolean() });

export async function toggleHiddenField(input: z.input<typeof hiddenSchema>): Promise<ActionResult> {
  const actor = await requirePermission("settings.roles", "edit");
  const { roleId, entity, field, hidden } = hiddenSchema.parse(input);
  const role = await prisma.role.findFirst({ where: { id: roleId, companyId: actor.companyId } });
  if (!role || role.key === OWNER_ROLE) return { ok: false, error: "Not editable." };
  if (hidden) await prisma.hiddenField.upsert({ where: { roleId_entity_field: { roleId, entity, field } }, create: { roleId, entity, field }, update: {} });
  else await prisma.hiddenField.deleteMany({ where: { roleId, entity, field } });
  await writeAudit({ companyId: actor.companyId, user: actor, action: "update", entity: "Role", entityId: roleId, label: role.name, before: { [`hide ${entity}.${field}`]: !hidden }, after: { [`hide ${entity}.${field}`]: hidden } });
  revalidatePath("/settings/roles");
  return { ok: true };
}

// ── Number series ────────────────────────────────────────
export async function updateNumberSeries(input: z.input<typeof numberSeriesSchema>): Promise<ActionResult> {
  const actor = await requirePermission("settings.number-series", "edit");
  const parsed = numberSeriesSchema.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const { id, ...data } = parsed.data;
  const before = await prisma.numberSeries.findFirst({ where: { id, companyId: actor.companyId } });
  if (!before) return { ok: false, error: "Series not found." };
  if (data.lastValue < before.lastValue) {
    const msg = `Counter can only move forward (currently ${before.lastValue}) — lowering it would re-issue existing numbers.`;
    return { ok: false, error: msg, fieldErrors: { lastValue: msg } };
  }
  const after = await prisma.numberSeries.update({ where: { id }, data: { ...data, updatedById: actor.id } });
  await writeAudit({ companyId: actor.companyId, user: actor, action: "update", entity: "NumberSeries", entityId: id, label: `${after.docType} series`, before, after });
  revalidatePath("/settings/number-series");
  return { ok: true };
}

