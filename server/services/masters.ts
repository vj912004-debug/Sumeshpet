import { prisma } from "../db";
import { writeAudit } from "../audit";
import { validateGstin, GST_STATES } from "@/lib/gstin";
import { customerSchema, itemSchema, vendorSchema, type CustomerInput, type ItemInput, type VendorInput } from "@/lib/schemas/masters";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

/** Next code like CUS-0001 for a master table. */
async function nextCode(tx: Tx, table: "customer" | "vendor", companyId: string, prefix: string) {
  const rows = await (tx[table] as unknown as { findMany: (a: object) => Promise<{ code: string }[]> }).findMany({
    where: { companyId, code: { startsWith: prefix + "-" } },
    select: { code: true },
  });
  const max = rows.reduce((m, r) => Math.max(m, Number(r.code.slice(prefix.length + 1)) || 0), 0);
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

/** Possible duplicates by trigram similarity on name (pg_trgm), excluding `id`. */
async function similarNames(table: "Customer" | "Vendor", companyId: string, name: string, excludeId?: string) {
  const rows = await prisma.$queryRawUnsafe<{ id: string; name: string; sim: number }[]>(
    `SELECT id, name, similarity(name, $1) AS sim FROM "${table}" WHERE "companyId" = $2 AND id <> $3 AND similarity(name, $1) > 0.45 ORDER BY sim DESC LIMIT 3`,
    name,
    companyId,
    excludeId ?? "",
  );
  return rows;
}

// ── Customers ─────────────────────────────────────────────────

export async function saveCustomer(ctx: ServiceCtx, input: CustomerInput, tx: Tx = prisma) {
  const data = customerSchema.parse(input);
  const fieldErrors: Record<string, string> = {};

  // GSTIN per address: format, checksum, and state match.
  const seenGstins = new Set<string>();
  data.addresses.forEach((a, i) => {
    if (!GST_STATES[a.stateCode]) fieldErrors[`addresses.${i}.stateCode`] = "Pick a valid state.";
    if (a.gstin) {
      const g = validateGstin(a.gstin);
      if (!g.valid) fieldErrors[`addresses.${i}.gstin`] = g.error;
      else if (g.stateCode !== a.stateCode) fieldErrors[`addresses.${i}.gstin`] = `GSTIN state code ${g.stateCode} does not match billing state ${GST_STATES[a.stateCode]}.`;
      else if (data.pan && g.pan !== data.pan) fieldErrors[`addresses.${i}.gstin`] = "GSTIN does not belong to the customer's PAN.";
      seenGstins.add(a.gstin);
    }
  });
  if (!data.addresses.some((a) => a.kind !== "SITE")) fieldErrors["addresses"] = "At least one address must be usable for billing.";
  if (Object.keys(fieldErrors).length) throw new BusinessError("Please fix the highlighted fields.", { fieldErrors });

  // Duplicate checks: GSTIN is a hard stop; similar name is a warning.
  if (seenGstins.size) {
    const clash = await tx.customerAddress.findFirst({
      where: { gstin: { in: [...seenGstins] }, isActive: true, customer: { companyId: ctx.companyId, id: { not: data.id ?? "" } } },
      include: { customer: true },
    });
    if (clash) throw new BusinessError(`GSTIN ${clash.gstin} already belongs to ${clash.customer.name} (${clash.customer.code}).`, { fieldErrors: { addresses: "Duplicate GSTIN" } });
  }
  if (!data.confirmDuplicate) {
    const similar = await similarNames("Customer", ctx.companyId, data.name, data.id);
    if (similar.length) throw new BusinessError("This may be a duplicate customer.", { warnings: similar.map((s) => s.name) });
  }

  // Exactly one default billing / shipping
  const addrs = data.addresses.map((a) => ({ ...a }));
  const firstBilling = addrs.findIndex((a) => a.kind !== "SITE");
  if (!addrs.some((a) => a.isDefaultBilling && a.kind !== "SITE")) addrs[firstBilling]!.isDefaultBilling = true;
  if (!addrs.some((a) => a.isDefaultShipping)) addrs[0]!.isDefaultShipping = true;
  let seenB = false, seenS = false;
  for (const a of addrs) {
    if (a.isDefaultBilling) { if (seenB || a.kind === "SITE") a.isDefaultBilling = false; else seenB = true; }
    if (a.isDefaultShipping) { if (seenS) a.isDefaultShipping = false; else seenS = true; }
  }
  if (data.contacts.length && !data.contacts.some((c) => c.isPrimary)) data.contacts[0]!.isPrimary = true;

  const header = {
    name: data.name, type: data.type, pan: emptyToNull(data.pan), phone: emptyToNull(data.phone), email: emptyToNull(data.email),
    website: emptyToNull(data.website), paymentTermsDays: data.paymentTermsDays, creditLimit: data.creditLimit, openingBalance: data.openingBalance,
    priceListId: emptyToNull(data.priceListId), salespersonId: emptyToNull(data.salespersonId), notes: emptyToNull(data.notes),
  };
  const addrData = (a: (typeof addrs)[number]) => ({
    label: a.label, kind: a.kind, gstin: emptyToNull(a.gstin), line1: a.line1, line2: emptyToNull(a.line2), city: a.city,
    state: GST_STATES[a.stateCode] ?? a.state, stateCode: a.stateCode, pincode: a.pincode, isDefaultBilling: a.isDefaultBilling, isDefaultShipping: a.isDefaultShipping,
  });
  const contactData = (c: (typeof data.contacts)[number]) => ({ name: c.name, designation: emptyToNull(c.designation), phone: emptyToNull(c.phone), email: emptyToNull(c.email), isPrimary: c.isPrimary });

  if (!data.id) {
    const code = await nextCode(tx, "customer", ctx.companyId, "CUS");
    const created = await tx.customer.create({
      data: {
        ...header, code, companyId: ctx.companyId, createdById: ctx.user?.id,
        addresses: { create: addrs.map(addrData) },
        contacts: { create: data.contacts.map(contactData) },
      },
    });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "Customer", entityId: created.id, label: `${created.code} · ${created.name}`, after: header }, tx);
    return created;
  }

  const before = await tx.customer.findFirst({ where: { id: data.id, companyId: ctx.companyId }, include: { addresses: true, contacts: true } });
  if (!before) throw new BusinessError("Customer not found.");
  const keepAddr = addrs.filter((a) => a.id).map((a) => a.id!);
  const keepContact = data.contacts.filter((c) => c.id).map((c) => c.id!);
  await tx.customerAddress.updateMany({ where: { customerId: data.id, id: { notIn: keepAddr } }, data: { isActive: false, isDefaultBilling: false, isDefaultShipping: false } });
  await tx.customerContact.updateMany({ where: { customerId: data.id, id: { notIn: keepContact } }, data: { isActive: false, isPrimary: false } });
  for (const a of addrs) {
    if (a.id) await tx.customerAddress.update({ where: { id: a.id }, data: { ...addrData(a), isActive: true } });
    else await tx.customerAddress.create({ data: { ...addrData(a), customerId: data.id } });
  }
  for (const c of data.contacts) {
    if (c.id) await tx.customerContact.update({ where: { id: c.id }, data: { ...contactData(c), isActive: true } });
    else await tx.customerContact.create({ data: { ...contactData(c), customerId: data.id } });
  }
  const after = await tx.customer.update({ where: { id: data.id }, data: { ...header, updatedById: ctx.user?.id } });
  const { addresses: _a, contacts: _c, ...beforeHeader } = before;
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "Customer", entityId: after.id, label: `${after.code} · ${after.name}`, before: { ...beforeHeader, addresses: before.addresses.filter((x) => x.isActive).length }, after: { ...after, addresses: addrs.length } }, tx);
  return after;
}

// ── Items ─────────────────────────────────────────────────────

export async function saveItem(ctx: ServiceCtx, input: ItemInput, tx: Tx = prisma, opts: { canSeeCost?: boolean } = {}) {
  const data = itemSchema.parse(input);
  const clash = await tx.item.findFirst({ where: { companyId: ctx.companyId, code: data.code, id: { not: data.id ?? "" } } });
  if (clash) throw new BusinessError(`Item code ${data.code} is already used by "${clash.name}".`, { fieldErrors: { code: "Code already in use" } });
  if (data.isConfigurable && (!data.capacityLph || !data.stages || !data.mounting)) {
    throw new BusinessError("A configurator base model needs capacity, stages and mounting.", { fieldErrors: { capacityLph: "Required for configurator models" } });
  }
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));
  const fields = {
    code: data.code, name: data.name, description: emptyToNull(data.description), type: data.type, hsnSac: data.hsnSac,
    taxRateId: data.taxRateId, uomId: data.uomId, reorderLevel: data.reorderLevel ? data.reorderLevel : null,
    standardCost: data.standardCost, salePrice: data.salePrice, floorPrice: data.floorPrice,
    capacityLph: num(data.capacityLph), stages: num(data.stages), mounting: emptyToNull(data.mounting), optionGroup: emptyToNull(data.optionGroup),
    isConfigurable: data.isConfigurable,
  };
  // A user who cannot see cost must not be able to overwrite it either.
  if (opts.canSeeCost === false) delete (fields as Partial<typeof fields>).standardCost;
  const before = data.id ? await tx.item.findFirst({ where: { id: data.id, companyId: ctx.companyId } }) : null;
  if (data.id && !before) throw new BusinessError("Item not found.");
  const item = data.id
    ? await tx.item.update({ where: { id: data.id }, data: { ...fields, updatedById: ctx.user?.id } })
    : await tx.item.create({ data: { ...fields, companyId: ctx.companyId, createdById: ctx.user?.id } });
  for (const [priceListId, rate] of Object.entries(data.prices)) {
    if (rate === "" || rate == null) await tx.itemPrice.deleteMany({ where: { priceListId, itemId: item.id } });
    else await tx.itemPrice.upsert({ where: { priceListId_itemId: { priceListId, itemId: item.id } }, create: { priceListId, itemId: item.id, rate }, update: { rate } });
  }
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: data.id ? "update" : "create", entity: "Item", entityId: item.id, label: `${item.code} · ${item.name}`, before, after: item }, tx);
  return item;
}

// ── Vendors ───────────────────────────────────────────────────

export async function saveVendor(ctx: ServiceCtx, input: VendorInput, tx: Tx = prisma) {
  const data = vendorSchema.parse(input);
  let stateCode = emptyToNull(data.stateCode);
  let pan = emptyToNull(data.pan);
  if (data.gstin) {
    const g = validateGstin(data.gstin);
    if (!g.valid) throw new BusinessError(g.error, { fieldErrors: { gstin: g.error } });
    stateCode = g.stateCode;
    pan = pan ?? g.pan;
    const clash = await tx.vendor.findFirst({ where: { companyId: ctx.companyId, gstin: data.gstin, id: { not: data.id ?? "" } } });
    if (clash) throw new BusinessError(`GSTIN already belongs to vendor ${clash.name} (${clash.code}).`, { fieldErrors: { gstin: "Duplicate GSTIN" } });
  }
  if (!data.confirmDuplicate) {
    const similar = await similarNames("Vendor", ctx.companyId, data.name, data.id);
    if (similar.length) throw new BusinessError("This may be a duplicate vendor.", { warnings: similar.map((s) => s.name) });
  }
  const fields = {
    name: data.name, gstin: emptyToNull(data.gstin), pan, line1: emptyToNull(data.line1), city: emptyToNull(data.city),
    stateCode, state: stateCode ? GST_STATES[stateCode] ?? null : null, pincode: emptyToNull(data.pincode), phone: emptyToNull(data.phone),
    email: emptyToNull(data.email), tdsSection: emptyToNull(data.tdsSection), paymentTermsDays: data.paymentTermsDays,
    rating: data.rating === "" || data.rating == null ? null : Number(data.rating), itemsSupplied: emptyToNull(data.itemsSupplied),
  };
  const before = data.id ? await tx.vendor.findFirst({ where: { id: data.id, companyId: ctx.companyId } }) : null;
  if (data.id && !before) throw new BusinessError("Vendor not found.");
  const v = data.id
    ? await tx.vendor.update({ where: { id: data.id }, data: { ...fields, updatedById: ctx.user?.id } })
    : await tx.vendor.create({ data: { ...fields, code: await nextCode(tx, "vendor", ctx.companyId, "VEN"), companyId: ctx.companyId, createdById: ctx.user?.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: data.id ? "update" : "create", entity: "Vendor", entityId: v.id, label: `${v.code} · ${v.name}`, before, after: v }, tx);
  return v;
}

export async function setActive(ctx: ServiceCtx, entity: "customer" | "item" | "vendor", id: string, isActive: boolean) {
  const model = prisma[entity] as unknown as { findFirst: (a: object) => Promise<{ id: string; name: string } | null>; update: (a: object) => Promise<unknown> };
  const row = await model.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!row) throw new BusinessError("Record not found.");
  await model.update({ where: { id }, data: { isActive, updatedById: ctx.user?.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: entity[0]!.toUpperCase() + entity.slice(1), entityId: id, label: row.name, before: { isActive: !isActive }, after: { isActive } });
}
