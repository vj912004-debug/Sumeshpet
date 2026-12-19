"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission } from "../session";
import { isFieldHidden } from "@/lib/permissions";
import { writeAudit } from "../audit";
import { saveCustomer, saveItem, saveVendor, setActive } from "../services/masters";
import type { CustomerInput, ItemInput, VendorInput } from "@/lib/schemas/masters";
import { SIMPLE_MASTERS, type SimpleMasterKey } from "@/lib/simple-masters";
import { lookupGstin } from "../integrations/gst-lookup";
import { run, serviceCtx, type ActionResult } from "./_util";

export async function saveCustomerAction(input: CustomerInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("master.customer", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const c = await prisma.$transaction((tx) => saveCustomer(ctx, input, tx));
    revalidatePath("/sell/customers");
    return { id: c.id };
  });
}

export async function saveItemAction(input: ItemInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("master.item", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const canSeeCost = !isFieldHidden(user.permissions, "Item", "standardCost");
    const i = await prisma.$transaction((tx) => saveItem(ctx, input, tx, { canSeeCost }));
    revalidatePath("/buy/items");
    return { id: i.id };
  });
}

export async function saveVendorAction(input: VendorInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("master.vendor", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const v = await prisma.$transaction((tx) => saveVendor(ctx, input, tx));
    revalidatePath("/buy/vendors");
    return { id: v.id };
  });
}

const MODULE = { customer: "master.customer", item: "master.item", vendor: "master.vendor" } as const;
const PATH = { customer: "/sell/customers", item: "/buy/items", vendor: "/buy/vendors" } as const;

export async function setMasterActive(entity: "customer" | "item" | "vendor", id: string, isActive: boolean): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission(MODULE[entity], "edit");
    await setActive(await serviceCtx(user), entity, id, isActive);
    revalidatePath(PATH[entity]);
    return undefined;
  });
}

export async function gstinLookupAction(gstin: string) {
  await requirePermission("master.customer", "view");
  return lookupGstin(gstin);
}

// ── Simple masters (UoM, tax rates, locations, terms, price lists, approval rules) ──

export async function saveSimpleMaster(key: SimpleMasterKey, input: Record<string, unknown>): Promise<ActionResult> {
  return run(async () => {
    const def = SIMPLE_MASTERS[key];
    const user = await requirePermission(def.module, input.id ? "edit" : "create");
    const parsed = def.schema.parse(input) as Record<string, unknown> & { id?: string };
    const { id, ...data } = parsed;
    const model = (prisma as unknown as Record<string, { findFirst: (a: object) => Promise<Record<string, unknown> | null>; create: (a: object) => Promise<{ id: string }>; update: (a: object) => Promise<{ id: string }>; updateMany: (a: object) => Promise<unknown> }>)[def.model]!;
    if (def.uniqueField) {
      const clash = await model.findFirst({ where: { companyId: user.companyId, [def.uniqueField]: data[def.uniqueField], id: { not: id ?? "" } } });
      if (clash) throw Object.assign(new (await import("../services/types")).BusinessError(`"${String(data[def.uniqueField])}" already exists.`), { fieldErrors: { [def.uniqueField]: "Already exists" } });
    }
    if ("isDefault" in data && data.isDefault) await model.updateMany({ where: { companyId: user.companyId, ...(def.model === "termsTemplate" ? { kind: data.kind } : {}) }, data: { isDefault: false } });
    const before = id ? await model.findFirst({ where: { id, companyId: user.companyId } }) : null;
    if (id && !before) throw new (await import("../services/types")).BusinessError("Record not found.");
    const row = id
      ? await model.update({ where: { id }, data: { ...data, updatedById: user.id } })
      : await model.create({ data: { ...data, companyId: user.companyId, createdById: user.id } });
    await writeAudit({ companyId: user.companyId, user, action: id ? "update" : "create", entity: def.entity, entityId: row.id, label: String(data[def.labelField] ?? ""), before, after: data });
    revalidatePath(def.path);
    return undefined;
  });
}

export async function toggleSimpleMaster(key: SimpleMasterKey, id: string, isActive: boolean): Promise<ActionResult> {
  return run(async () => {
    const def = SIMPLE_MASTERS[key];
    const user = await requirePermission(def.module, "edit");
    const model = (prisma as unknown as Record<string, { updateMany: (a: object) => Promise<{ count: number }> }>)[def.model]!;
    await model.updateMany({ where: { id, companyId: user.companyId }, data: { isActive, updatedById: user.id } });
    await writeAudit({ companyId: user.companyId, user, action: "status", entity: def.entity, entityId: id, before: { isActive: !isActive }, after: { isActive } });
    revalidatePath(def.path);
    return undefined;
  });
}

