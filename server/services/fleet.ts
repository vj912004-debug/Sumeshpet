import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { asIso, todayIst } from "@/lib/dates";
import { clashMessage, findClashes, machineStateOn, type Block } from "@/lib/availability";
import { BUSINESS_CONFIG } from "@/lib/config";
import { closeMaintenanceSchema, machineSchema, maintenanceSchema, rateCardSchema, type MachineInput, type RateCardInput } from "@/lib/schemas/rent";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";
import type { z } from "zod";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

export const toBlock = (b: { id: string; machineId: string; fromDate: Date; toDate: Date; kind: string; label: string; isActive: boolean }): Block => ({
  id: b.id, machineId: b.machineId, fromDate: asIso(b.fromDate)!, toDate: asIso(b.toDate)!, kind: b.kind, label: b.label, isActive: b.isActive,
});

/** Active blocks of the given machines (for clash checks). */
export async function machineBlocks(tx: Tx, machineIds: string[]): Promise<Block[]> {
  const rows = await tx.rentalBooking.findMany({ where: { machineId: { in: machineIds }, isActive: true } });
  return rows.map(toBlock);
}

/** Throws a plain-language clash error (rule 4) when [from, to] collides with another block. */
export async function assertFree(tx: Tx, machine: { id: string; code: string; name: string }, from: string, to: string, ignoreIds: string[] = []) {
  const blocks = await machineBlocks(tx, [machine.id]);
  const clash = findClashes(blocks, machine.id, from, to, ignoreIds);
  if (clash.length) throw new BusinessError(clashMessage(`${machine.code} (${machine.name})`, clash, blocks, machine.id, from, to, ignoreIds));
}

/** Recompute the cached fleet status (and location) of machines from bookings, lines and maintenance. */
export async function refreshMachineStatus(tx: Tx, machineIds: string[], today = todayIst()) {
  if (!machineIds.length) return;
  const machines = await tx.rentalMachine.findMany({
    where: { id: { in: machineIds } },
    include: {
      bookings: { where: { isActive: true } },
      lines: { where: { status: { in: ["BOOKED", "DISPATCHED", "RETURNED"] } }, include: { contract: { select: { siteAddress: true, status: true } } } },
    },
  });
  for (const m of machines) {
    const lines = m.lines.filter((l) => l.contract.status !== "CANCELLED").map((l) => ({ status: l.status, dispatchedAt: asIso(l.dispatchedAt), returnedAt: asIso(l.returnedAt) }));
    // a breakdown attended at site keeps the machine "on rent"
    const atSiteJobs = new Set((await tx.maintenanceJob.findMany({ where: { machineId: m.id, atSite: true }, select: { id: true } })).map((j) => j.id));
    const blocks = m.bookings.filter((b) => !(b.maintenanceJobId && atSiteJobs.has(b.maintenanceJobId))).map(toBlock);
    const status = machineStateOn(today, m, blocks, lines, BUSINESS_CONFIG.reserveHorizonDays);
    const onSite = m.lines.find((l) => l.status === "DISPATCHED");
    const site = onSite?.contract.siteAddress as { city?: string; label?: string } | undefined;
    const location = status === "ON_RENT" || (status === "IN_TRANSIT" && onSite) ? `At site · ${site?.city ?? "customer site"}` : status === "MAINTENANCE" ? "Workshop" : "Rental yard";
    if (status !== m.status || location !== m.location) await tx.rentalMachine.update({ where: { id: m.id }, data: { status, location } });
  }
}

export async function refreshAllMachineStatuses(companyId: string, tx: Tx = prisma) {
  const ids = (await tx.rentalMachine.findMany({ where: { companyId }, select: { id: true } })).map((m) => m.id);
  await refreshMachineStatus(tx, ids);
  return ids.length;
}

// ── Machines & rate cards ─────────────────────────────────────

export async function saveMachine(ctx: ServiceCtx, input: MachineInput, opts: { canSeeCost: boolean }) {
  const d = machineSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const dupe = await tx.rentalMachine.findFirst({ where: { companyId: ctx.companyId, id: d.id ? { not: d.id } : undefined, OR: [{ code: d.code }, { serialNo: d.serialNo }] } });
    if (dupe) throw new BusinessError(dupe.code === d.code ? `Asset tag ${d.code} is already used by ${dupe.name}.` : `Serial no. ${d.serialNo} is already registered as ${dupe.code}.`, { fieldErrors: dupe.code === d.code ? { code: "Already used" } : { serialNo: "Already registered" } });
    if (d.itemId) {
      const item = await tx.item.findFirst({ where: { id: d.itemId, companyId: ctx.companyId } });
      if (!item || item.type !== "RENTAL") throw new BusinessError("Pick a rental item (it carries the rate card and SAC).", { fieldErrors: { itemId: "Must be a rental item" } });
    }
    const data = {
      code: d.code, serialNo: d.serialNo, name: d.name, itemId: d.itemId || null, capacityLph: d.capacityLph, stages: d.stages, mounting: emptyToNull(d.mounting),
      yearOfMfg: d.yearOfMfg, purchaseDate: toDate(d.purchaseDate), location: d.location, hourMeter: d.hourMeter, notes: emptyToNull(d.notes),
      ...(opts.canSeeCost ? { purchaseCost: d.purchaseCost } : {}),
    };
    if (d.id) {
      const before = await tx.rentalMachine.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
      if (!before) throw new BusinessError("Machine not found.");
      const after = await tx.rentalMachine.update({ where: { id: d.id }, data: { ...data, updatedById: ctx.user?.id } });
      await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "RentalMachine", entityId: after.id, label: `${after.code} ${after.name}`, before: { ...before, purchaseCost: before.purchaseCost.toString(), hourMeter: before.hourMeter.toString() }, after: { ...after, purchaseCost: after.purchaseCost.toString(), hourMeter: after.hourMeter.toString() } }, tx);
      return after;
    }
    const m = await tx.rentalMachine.create({ data: { ...data, companyId: ctx.companyId, branchId: ctx.branchId, createdById: ctx.user?.id } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "RentalMachine", entityId: m.id, label: `${m.code} ${m.name}`, after: { code: m.code, serialNo: m.serialNo, name: m.name } }, tx);
    return m;
  });
}

export async function setMachineActive(ctx: ServiceCtx, id: string, isActive: boolean) {
  return prisma.$transaction(async (tx) => {
    const m = await tx.rentalMachine.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!m) throw new BusinessError("Machine not found.");
    if (!isActive) {
      const future = await tx.rentalBooking.findFirst({ where: { machineId: id, isActive: true, kind: "CONTRACT", toDate: { gte: toDate(todayIst())! } } });
      if (future) throw new BusinessError(`${m.code} has a current or future booking (${future.label}). Close or move it before retiring the machine.`);
    }
    await tx.rentalMachine.update({ where: { id }, data: { isActive } });
    await refreshMachineStatus(tx, [id]);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "RentalMachine", entityId: id, label: `${m.code} ${m.name}`, before: { isActive: m.isActive }, after: { isActive } }, tx);
  });
}

export async function saveRateCard(ctx: ServiceCtx, input: RateCardInput) {
  const d = rateCardSchema.parse(input);
  const item = await prisma.item.findFirst({ where: { id: d.itemId, companyId: ctx.companyId } });
  if (!item || item.type !== "RENTAL") throw new BusinessError("Rate cards belong to rental items.");
  if (new Decimal(d.floorMonthRate).gt(d.monthRate)) throw new BusinessError("Floor rate cannot be above the monthly rate.", { fieldErrors: { floorMonthRate: "Above monthly rate" } });
  const before = await prisma.rentalRateCard.findUnique({ where: { itemId: d.itemId } });
  const row = await prisma.rentalRateCard.upsert({
    where: { itemId: d.itemId },
    update: { ...d, updatedById: ctx.user?.id },
    create: { ...d, companyId: ctx.companyId, createdById: ctx.user?.id },
  });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: before ? "update" : "create", entity: "RentalRateCard", entityId: row.id, label: `Rate card · ${item.name}`, before: before ? { day: before.dayRate.toString(), week: before.weekRate.toString(), month: before.monthRate.toString(), minDays: before.minDays, deposit: before.depositAmount.toString() } : null, after: { day: d.dayRate, week: d.weekRate, month: d.monthRate, minDays: d.minDays, deposit: d.depositAmount } });
  return row;
}

// ── Maintenance ───────────────────────────────────────────────

export async function openMaintenance(ctx: ServiceCtx, input: z.input<typeof maintenanceSchema>, tx?: Tx) {
  const d = maintenanceSchema.parse(input);
  const work = async (t: Tx) => {
    const m = await t.rentalMachine.findFirst({ where: { id: d.machineId, companyId: ctx.companyId } });
    if (!m) throw new BusinessError("Machine not found.");
    const onRent = await t.rentalContractLine.findFirst({ where: { machineId: m.id, status: "DISPATCHED" }, include: { contract: { select: { id: true, docNo: true } } } });
    if (onRent && !d.atSite) throw new BusinessError(`${m.code} is on rent under ${onRent.contract.docNo}. Log it as a breakdown attended at site, or return the machine first.`);
    if (!d.atSite) await assertFree(t, m, d.fromDate, d.toDate);
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "MJ", fyId: ctx.fyId }, t);
    const job = await t.maintenanceJob.create({
      data: {
        companyId: ctx.companyId, fyId: ctx.fyId, docNo, docDate: toDate(todayIst())!, machineId: m.id, kind: d.kind, contractId: d.contractId ?? onRent?.contract.id ?? null,
        atSite: d.atSite, fromDate: toDate(d.fromDate)!, toDate: toDate(d.toDate)!, description: d.description, createdById: ctx.user?.id,
      },
    });
    if (!d.atSite) await t.rentalBooking.create({ data: { companyId: ctx.companyId, machineId: m.id, fromDate: job.fromDate, toDate: job.toDate, kind: "MAINTENANCE", maintenanceJobId: job.id, label: `${docNo} · ${d.kind === "PREVENTIVE" ? "preventive" : d.kind === "DAMAGE_REPAIR" ? "damage repair" : d.kind === "PRE_DISPATCH" ? "pre-dispatch" : "breakdown"}` } });
    await refreshMachineStatus(t, [m.id]);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "MaintenanceJob", entityId: job.id, label: `${docNo} · ${m.code}`, after: { kind: d.kind, from: d.fromDate, to: d.toDate, atSite: d.atSite } }, t);
    return job;
  };
  return tx ? work(tx) : prisma.$transaction(work);
}

export async function closeMaintenance(ctx: ServiceCtx, jobId: string, input: z.input<typeof closeMaintenanceSchema>) {
  const d = closeMaintenanceSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const job = await tx.maintenanceJob.findFirst({ where: { id: jobId, companyId: ctx.companyId } });
    if (!job) throw new BusinessError("Maintenance job not found.");
    if (job.status !== "OPEN") throw new BusinessError("This job is already closed.");
    if (d.closedOn < asIso(job.fromDate)!) throw new BusinessError("Closing date is before the job started.");
    await tx.maintenanceSpare.deleteMany({ where: { jobId } });
    await tx.maintenanceJob.update({
      where: { id: jobId },
      data: { status: "DONE", workDone: d.workDone, labourCost: d.labourCost, otherCost: d.otherCost, closedAt: new Date(), toDate: toDate(d.closedOn)!, updatedById: ctx.user?.id, spares: { create: d.spares.map((s) => ({ itemId: s.itemId || null, description: s.description, qty: s.qty, unitCost: s.unitCost })) } },
    });
    // the machine is free again from the next day
    await tx.rentalBooking.updateMany({ where: { maintenanceJobId: jobId }, data: { toDate: toDate(d.closedOn)! } });
    await tx.rentalMachine.update({ where: { id: job.machineId }, data: { updatedById: ctx.user?.id } });
    await refreshMachineStatus(tx, [job.machineId]);
    const spareCost = d.spares.reduce((s, x) => s.add(new Decimal(x.qty).mul(x.unitCost)), new Decimal(0));
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "MaintenanceJob", entityId: jobId, label: `${job.docNo} closed`, before: { status: "OPEN" }, after: { status: "DONE", workDone: d.workDone, cost: spareCost.add(d.labourCost).add(d.otherCost).toFixed(2) } }, tx);
  });
}

export async function cancelMaintenance(ctx: ServiceCtx, jobId: string) {
  return prisma.$transaction(async (tx) => {
    const job = await tx.maintenanceJob.findFirst({ where: { id: jobId, companyId: ctx.companyId } });
    if (!job || job.status !== "OPEN") throw new BusinessError("Only open jobs can be cancelled.");
    await tx.maintenanceJob.update({ where: { id: jobId }, data: { status: "CANCELLED" } });
    await tx.rentalBooking.updateMany({ where: { maintenanceJobId: jobId }, data: { isActive: false } });
    await refreshMachineStatus(tx, [job.machineId]);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "MaintenanceJob", entityId: jobId, label: job.docNo, before: { status: "OPEN" }, after: { status: "CANCELLED" } }, tx);
  });
}

export const jobCost = (j: { labourCost: Decimal.Value; otherCost: Decimal.Value; spares: { qty: Decimal.Value; unitCost: Decimal.Value }[] }) =>
  j.spares.reduce((s, x) => s.add(new Decimal(x.qty.toString()).mul(x.unitCost.toString())), new Decimal(j.labourCost.toString()).add(j.otherCost.toString()));
