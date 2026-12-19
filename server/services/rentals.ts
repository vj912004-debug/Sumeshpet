import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { addDays, addMonths, asIso, daysInclusive, todayIst } from "@/lib/dates";
import { clashMessage, findClashes } from "@/lib/availability";
import { isInterState, placeOfSupply } from "@/lib/tax";
import { BUSINESS_CONFIG } from "@/lib/config";
import { assertTransition } from "@/lib/rent-serve";
import { contractSchema, depositSchema, dispatchSchema, extendSchema, returnSchema, type ContractInput, type DispatchInput, type ReturnInput } from "@/lib/schemas/rent";
import { assertFree, machineBlocks, openMaintenance, refreshMachineStatus } from "./fleet";
import { linkDocs } from "./chain";
import { notifyRole, clearNotifications } from "./notify";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";
import type { z } from "zod";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
type Addr = { label: string; line1: string; line2: string | null; city: string; state: string; stateCode: string; pincode: string; gstin: string | null };
const snap = (a: Addr) => ({ label: a.label, line1: a.line1, line2: a.line2, city: a.city, state: a.state, stateCode: a.stateCode, pincode: a.pincode, gstin: a.gstin });

async function assertFyDate(tx: Tx, fyId: string, iso: string, what = "Date") {
  const fy = await tx.financialYear.findUniqueOrThrow({ where: { id: fyId } });
  if (fy.isClosed) throw new BusinessError(`FY ${fy.code} is closed. Switch to the current financial year.`);
  const d = toDate(iso)!;
  if (d < fy.startDate || d > fy.endDate) throw new BusinessError(`${what} is outside FY ${fy.code}.`);
}

async function loadContract(tx: Tx, ctx: ServiceCtx, id: string) {
  const c = await tx.rentalContract.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: { include: { machine: true }, orderBy: { lineNo: "asc" } } } });
  if (!c) throw new BusinessError("Rental contract not found.");
  return c;
}

// ── Draft ─────────────────────────────────────────────────────

export async function saveContract(ctx: ServiceCtx, input: ContractInput, tx: Tx = prisma) {
  const d = contractSchema.parse(input);
  const customer = await tx.customer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId }, include: { addresses: true, contacts: true } });
  if (!customer) throw new BusinessError("Customer not found.", { fieldErrors: { customerId: "Pick a customer" } });
  if (!customer.isActive) throw new BusinessError(`${customer.name} is inactive.`);
  const billing = customer.addresses.find((a) => a.id === d.billingAddressId && a.kind !== "SITE");
  if (!billing) throw new BusinessError("Pick a billing address of this customer.", { fieldErrors: { billingAddressId: "Not a billing address" } });
  const site = customer.addresses.find((a) => a.id === d.siteAddressId);
  if (!site) throw new BusinessError("Pick the site address of this customer.", { fieldErrors: { siteAddressId: "Not an address of this customer" } });
  const contact = d.contactId ? customer.contacts.find((c) => c.id === d.contactId) : null;
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { stateCode: true } });
  const pos = placeOfSupply({ kind: "RENTAL", billingStateCode: billing.stateCode, shippingStateCode: site.stateCode, servicePosRule: BUSINESS_CONFIG.servicePosRule });

  const machines = await tx.rentalMachine.findMany({ where: { id: { in: d.lines.map((l) => l.machineId) }, companyId: ctx.companyId }, include: { item: true } });
  const byId = new Map(machines.map((m) => [m.id, m]));
  for (const [i, l] of d.lines.entries()) {
    const m = byId.get(l.machineId);
    if (!m) throw new BusinessError(`Line ${i + 1}: machine not found.`);
    if (!m.isActive) throw new BusinessError(`${m.code} is retired.`);
  }
  // early clash feedback against confirmed bookings (the hard check repeats at confirmation)
  const blocks = await machineBlocks(tx, machines.map((m) => m.id));
  const ownLineIds = d.id ? (await tx.rentalContractLine.findMany({ where: { contractId: d.id }, select: { id: true } })).map((x) => x.id) : [];
  const ownBlockIds = ownLineIds.length ? (await tx.rentalBooking.findMany({ where: { contractLineId: { in: ownLineIds } }, select: { id: true } })).map((x) => x.id) : [];
  for (const m of machines) {
    const clash = findClashes(blocks, m.id, d.startDate, d.endDate, ownBlockIds);
    if (clash.length) throw new BusinessError(`${clashMessage(`${m.code} (${m.name})`, clash, blocks, m.id, d.startDate, d.endDate, ownBlockIds)} Pick another machine or change the dates.`, { fieldErrors: { lines: "Machine not free" } });
  }

  const header = {
    docDate: toDate(d.docDate)!, customerId: customer.id, billingAddressId: billing.id, siteAddressId: site.id, contactId: contact?.id ?? null,
    customerName: customer.name, billingGstin: billing.gstin, billingAddress: snap(billing), siteAddress: snap(site), contactName: contact?.name ?? null,
    placeOfSupply: pos, isInterState: isInterState(company.stateCode, pos), customerPoNo: emptyToNull(d.customerPoNo), customerPoDate: toDate(d.customerPoDate),
    startDate: toDate(d.startDate)!, endDate: toDate(d.endDate)!, currentEndDate: toDate(d.endDate)!, billingBasis: d.billingBasis, minDays: d.minDays,
    depositAmount: d.depositAmount, transportCharges: d.transportCharges, transportCost: d.transportCost, operatorRequired: d.operatorRequired,
    operatorDayRate: d.operatorDayRate, terms: emptyToNull(d.terms), notes: emptyToNull(d.notes), sourceQuoteId: d.sourceQuoteId || null,
  };
  const lines = d.lines.map((l, i) => {
    const m = byId.get(l.machineId)!;
    return {
      lineNo: i + 1, machineId: m.id, itemId: m.itemId, rate: l.rate,
      description: l.description?.trim() || m.item?.name.replace(/\s*\(per (month|day|week)\)/i, "") || m.name,
      hsnSac: m.item?.hsnSac ?? BUSINESS_CONFIG.rentalSac, taxRatePct: "18",
    };
  });
  await assertFyDate(tx, ctx.fyId, d.docDate, "Contract date");

  if (!d.id) {
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "RC", fyId: ctx.fyId }, tx);
    const c = await tx.rentalContract.create({ data: { ...header, docNo, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, lines: { create: lines } } });
    if (d.sourceQuoteId) {
      const q = await tx.salesDoc.findFirst({ where: { id: d.sourceQuoteId, companyId: ctx.companyId } });
      if (q) {
        await linkDocs(tx, ctx.companyId, { type: q.docType, id: q.id, no: q.docNo }, { type: "RC", id: c.id, no: docNo });
        if (["APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(q.status)) await tx.salesDoc.update({ where: { id: q.id }, data: { status: "CONVERTED" } });
      }
    }
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "RentalContract", entityId: c.id, label: `Rental contract ${docNo}`, after: { customer: customer.name, from: d.startDate, to: d.endDate, machines: lines.length } }, tx);
    return c;
  }
  const before = await tx.rentalContract.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
  if (!before) throw new BusinessError("Rental contract not found.");
  if (before.status !== "DRAFT") throw new BusinessError("Only draft contracts can be edited. Use Extend for a new end date.");
  await tx.rentalContractLine.deleteMany({ where: { contractId: before.id } });
  const after = await tx.rentalContract.update({ where: { id: before.id }, data: { ...header, updatedById: ctx.user?.id, lines: { create: lines } } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "RentalContract", entityId: after.id, label: `Rental contract ${after.docNo}`, before: { from: asIso(before.startDate), to: asIso(before.endDate), deposit: before.depositAmount.toString() }, after: { from: d.startDate, to: d.endDate, deposit: d.depositAmount } }, tx);
  return after;
}

/** One click from an approved rental quotation: a pre-filled draft contract with free machines picked. */
export async function contractFromQuote(ctx: ServiceCtx, quoteId: string) {
  return prisma.$transaction(async (tx) => {
    const q = await tx.salesDoc.findFirst({ where: { id: quoteId, companyId: ctx.companyId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    if (!q) throw new BusinessError("Quotation not found.");
    if (q.kind !== "RENTAL") throw new BusinessError("Only rental quotations become rental contracts.");
    if (!["APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(q.status)) throw new BusinessError("Approve the quotation before creating the contract.");
    const existing = await tx.documentLink.findFirst({ where: { parentId: q.id, childType: "RC" } });
    if (existing) {
      const c = await tx.rentalContract.findUnique({ where: { id: existing.childId } });
      if (c && c.status !== "CANCELLED") throw new BusinessError(`Contract ${c.docNo} already exists for this quotation.`);
    }
    const start = addDays(todayIst(), 2);
    const rentalLines = q.lines.filter((l) => l.itemId);
    if (!rentalLines.length) throw new BusinessError("The quotation has no rental item lines.");
    let end = start;
    const picked: string[] = [];
    const lines: { machineId: string; rate: string; description: string }[] = [];
    let deposit = new Decimal(0);
    let minDays = 30;
    for (const l of rentalLines) {
      const months = Math.max(1, Math.round(Number(l.qty)));
      const lineEnd = l.uomCode === "DAY" ? addDays(start, months - 1) : l.uomCode === "WEEK" ? addDays(start, months * 7 - 1) : addDays(addMonths(start, months), -1);
      if (lineEnd > end) end = lineEnd;
      const candidates = await tx.rentalMachine.findMany({ where: { companyId: ctx.companyId, itemId: l.itemId!, isActive: true }, orderBy: { code: "asc" } });
      if (!candidates.length) throw new BusinessError(`No fleet machine is registered for "${l.description}". Add one on the fleet board first.`);
      const blocks = await machineBlocks(tx, candidates.map((c) => c.id));
      const free = candidates.find((c) => !picked.includes(c.id) && !findClashes(blocks, c.id, start, lineEnd).length) ?? candidates.find((c) => !picked.includes(c.id)) ?? candidates[0]!;
      picked.push(free.id);
      const net = new Decimal(l.rate.toString()).mul(new Decimal(100).sub(l.discountPct.toString())).div(100).toDecimalPlaces(2);
      lines.push({ machineId: free.id, rate: net.toFixed(2), description: l.description.split("\n")[0]!.replace(/\s*\(per (month|day|week)\)/i, "") });
      const card = await tx.rentalRateCard.findUnique({ where: { itemId: l.itemId! } });
      if (card) { deposit = deposit.add(card.depositAmount.toString()); minDays = Math.max(minDays, card.minDays); }
    }
    return saveContract(ctx, {
      docDate: todayIst(), customerId: q.customerId, billingAddressId: q.billingAddressId ?? "", siteAddressId: q.shippingAddressId ?? q.billingAddressId ?? "",
      contactId: q.contactId, customerPoNo: q.customerPoNo ?? "", customerPoDate: asIso(q.customerPoDate) ?? "", startDate: start, endDate: end,
      billingBasis: "MONTH", minDays, depositAmount: deposit.toFixed(2), transportCharges: "0", transportCost: "0", operatorRequired: false, operatorDayRate: "0",
      terms: [q.paymentTerms, q.deliveryTerms, q.otherTerms].filter(Boolean).join("\n"), notes: q.subject ?? "", sourceQuoteId: q.id, lines,
    }, tx);
  }, { timeout: 20000 });
}

// ── Confirm, cancel ───────────────────────────────────────────

export async function confirmContract(ctx: ServiceCtx, id: string) {
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    assertTransition("contract", c.status, "CONFIRMED");
    if (!c.lines.length) throw new BusinessError("Add at least one machine.");
    const from = asIso(c.startDate)!;
    const to = asIso(c.currentEndDate)!;
    // row lock per machine so two people cannot confirm the same machine at once
    for (const l of c.lines) await tx.$executeRaw`SELECT id FROM "RentalMachine" WHERE id = ${l.machineId} FOR UPDATE`;
    for (const l of c.lines) await assertFree(tx, l.machine, from, to);
    for (const l of c.lines) {
      await tx.rentalBooking.create({ data: { companyId: ctx.companyId, machineId: l.machineId, fromDate: c.startDate, toDate: c.currentEndDate, kind: "CONTRACT", contractId: c.id, contractLineId: l.id, label: `${c.docNo} · ${c.customerName}` } });
    }
    await tx.rentalContract.update({ where: { id }, data: { status: "CONFIRMED", confirmedAt: new Date(), updatedById: ctx.user?.id } });
    await refreshMachineStatus(tx, c.lines.map((l) => l.machineId));
    await notifyRole(tx, ctx.companyId, "rental_manager", { title: `Dispatch due: ${c.docNo}`, body: `${c.customerName} · ${c.lines.map((l) => l.machine.code).join(", ")} from ${from.split("-").reverse().join("-")}`, href: `/rent/contracts/${c.id}`, entity: "RentalContract", entityId: c.id, dueAt: c.startDate, kind: "info" });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "RentalContract", entityId: id, label: `Rental contract ${c.docNo}`, before: { status: c.status }, after: { status: "CONFIRMED", booked: c.lines.map((l) => l.machine.code).join(", ") } }, tx);
  });
}

export async function cancelContract(ctx: ServiceCtx, id: string, reason: string) {
  if (!reason?.trim()) throw new BusinessError("Give a reason for cancelling.");
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    if (c.lines.some((l) => l.status === "DISPATCHED" || l.status === "RETURNED")) throw new BusinessError("A machine has already been dispatched; return it and close the contract instead.");
    assertTransition("contract", c.status, "CANCELLED");
    await tx.rentalBooking.updateMany({ where: { contractId: id }, data: { isActive: false } });
    await tx.rentalContractLine.updateMany({ where: { contractId: id }, data: { status: "CANCELLED" } });
    await tx.rentalContract.update({ where: { id }, data: { status: "CANCELLED", cancelledReason: reason.trim(), updatedById: ctx.user?.id } });
    await refreshMachineStatus(tx, c.lines.map((l) => l.machineId));
    await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "RentalContract", entityId: id, label: `Rental contract ${c.docNo}`, before: { status: c.status }, after: { status: "CANCELLED", reason } }, tx);
  });
}

// ── Dispatch & return (challans) ──────────────────────────────

export async function dispatchMachines(ctx: ServiceCtx, id: string, input: DispatchInput) {
  const d = dispatchSchema.parse(input);
  if (d.date > todayIst()) throw new BusinessError("Dispatch date cannot be in the future.");
  const missing = d.checklist.filter((c) => !c.ok);
  if (missing.length) throw new BusinessError(`Complete the pre-dispatch checklist: ${missing.map((m) => m.label.toLowerCase()).join("; ")}.`);
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    if (!["CONFIRMED", "ACTIVE"].includes(c.status)) throw new BusinessError("Confirm the contract before dispatching.");
    await assertFyDate(tx, ctx.fyId, d.date, "Dispatch date");
    const lines = c.lines.filter((l) => d.lineIds.includes(l.id));
    if (lines.length !== d.lineIds.length || lines.some((l) => l.status !== "BOOKED")) throw new BusinessError("Only booked machines can be dispatched.");
    const openJob = await tx.maintenanceJob.findFirst({ where: { machineId: { in: lines.map((l) => l.machineId) }, status: "OPEN", atSite: false } });
    if (openJob) throw new BusinessError(`A machine is still under maintenance (${openJob.docNo}). Close the job before dispatch.`);
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "RDC", fyId: ctx.fyId }, tx);
    const challan = await tx.rentalChallan.create({
      data: {
        companyId: ctx.companyId, fyId: ctx.fyId, docType: "RDC", docNo, docDate: toDate(d.date)!, contractId: id, vehicleNo: d.vehicleNo, transporter: emptyToNull(d.transporter),
        lrNo: emptyToNull(d.lrNo), driverName: emptyToNull(d.driverName), driverPhone: emptyToNull(d.driverPhone), checklist: d.checklist, notes: emptyToNull(d.notes),
        createdById: ctx.user?.id, createdByName: ctx.user?.name,
        lines: { create: lines.map((l) => ({ contractLineId: l.id, machineId: l.machineId, machineLabel: `${l.machine.code} · ${l.machine.serialNo}`, hourMeter: l.machine.hourMeter, condition: "OK" })) },
      },
    });
    for (const l of lines) {
      const booking = await tx.rentalBooking.findUnique({ where: { contractLineId: l.id } });
      // billing starts on the actual dispatch date; an early dispatch must still be free
      if (booking && d.date < asIso(booking.fromDate)!) await assertFree(tx, l.machine, d.date, asIso(booking.toDate)!, [booking.id]);
      if (booking) await tx.rentalBooking.update({ where: { id: booking.id }, data: { fromDate: toDate(d.date)! } });
      await tx.rentalContractLine.update({ where: { id: l.id }, data: { status: "DISPATCHED", dispatchedAt: toDate(d.date)! } });
    }
    if (c.status === "CONFIRMED") await tx.rentalContract.update({ where: { id }, data: { status: "ACTIVE" } });
    await refreshMachineStatus(tx, lines.map((l) => l.machineId));
    if (!c.lines.some((l) => l.status === "BOOKED" && !d.lineIds.includes(l.id))) await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "RentalContract", entityId: id, label: `${docNo} · ${c.docNo}`, after: { dispatched: lines.map((l) => l.machine.code).join(", "), date: d.date, vehicle: d.vehicleNo } }, tx);
    return challan;
  }, { timeout: 20000 });
}

export async function returnMachines(ctx: ServiceCtx, id: string, input: ReturnInput) {
  const d = returnSchema.parse(input);
  if (d.date > todayIst()) throw new BusinessError("Return date cannot be in the future.");
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    if (c.status !== "ACTIVE") throw new BusinessError("Only machines on rent can be returned.");
    await assertFyDate(tx, ctx.fyId, d.date, "Return date");
    const chosen = d.lines.map((r) => ({ r, l: c.lines.find((x) => x.id === r.lineId) }));
    for (const { l } of chosen) {
      if (!l || l.status !== "DISPATCHED") throw new BusinessError("Only machines on site can be returned.");
      if (d.date < asIso(l.dispatchedAt)!) throw new BusinessError(`${l.machine.code} was dispatched on ${asIso(l.dispatchedAt)!.split("-").reverse().join("-")}; the return date cannot be earlier.`);
    }
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "RRC", fyId: ctx.fyId }, tx);
    const challan = await tx.rentalChallan.create({
      data: {
        companyId: ctx.companyId, fyId: ctx.fyId, docType: "RRC", docNo, docDate: toDate(d.date)!, contractId: id, vehicleNo: emptyToNull(d.vehicleNo), transporter: emptyToNull(d.transporter),
        checklist: d.checklist, notes: emptyToNull(d.notes), createdById: ctx.user?.id, createdByName: ctx.user?.name,
        lines: { create: chosen.map(({ r, l }) => ({ contractLineId: l!.id, machineId: l!.machineId, machineLabel: `${l!.machine.code} · ${l!.machine.serialNo}`, hourMeter: r.hourMeter || null, condition: r.condition, remarks: emptyToNull(r.remarks) })) },
      },
    });
    let damages = 0;
    for (const { r, l } of chosen) {
      await tx.rentalContractLine.update({ where: { id: l!.id }, data: { status: "RETURNED", returnedAt: toDate(d.date)! } });
      await tx.rentalBooking.updateMany({ where: { contractLineId: l!.id }, data: { toDate: toDate(d.date)! } });
      if (r.hourMeter && new Decimal(r.hourMeter).gte(l!.machine.hourMeter.toString())) await tx.rentalMachine.update({ where: { id: l!.machineId }, data: { hourMeter: r.hourMeter } });
      if (r.condition !== "OK") {
        damages++;
        const est = r.repairEstimate || "0";
        // repair job blocks the machine from the day after return for a week (editable)
        const job = await openMaintenance(ctx, { machineId: l!.machineId, kind: "DAMAGE_REPAIR", fromDate: addDays(d.date, 1), toDate: addDays(d.date, 7), description: `Return damage (${c.docNo}): ${r.remarks || r.condition.toLowerCase().replace("_", " ")}`, contractId: c.id, atSite: false }, tx);
        await tx.damageAssessment.create({ data: { companyId: ctx.companyId, contractId: c.id, contractLineId: l!.id, machineId: l!.machineId, challanId: challan.id, description: r.remarks || (r.condition === "PARTS_MISSING" ? "Parts missing on return" : "Damage on return"), repairEstimate: est, chargeAmount: r.chargeAmount || est, maintenanceJobId: job.id, createdById: ctx.user?.id } });
      }
    }
    await refreshMachineStatus(tx, chosen.map(({ l }) => l!.machineId));
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "RentalContract", entityId: id, label: `${docNo} · ${c.docNo}`, after: { returned: chosen.map(({ l }) => l!.machine.code).join(", "), date: d.date, damages } }, tx);
    return challan;
  }, { timeout: 20000 });
}

// ── Extension (amendment, never edits the original) ───────────

export async function extendContract(ctx: ServiceCtx, id: string, input: z.input<typeof extendSchema>) {
  const d = extendSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    if (!["CONFIRMED", "ACTIVE"].includes(c.status)) throw new BusinessError("Only confirmed or running contracts can be amended.");
    const oldEnd = asIso(c.currentEndDate)!;
    if (d.newEndDate === oldEnd) throw new BusinessError("The new end date is the same as the current one.");
    const extending = d.newEndDate > oldEnd;
    const active = c.lines.filter((l) => l.status === "BOOKED" || l.status === "DISPATCHED");
    if (!extending) {
      if (d.newEndDate < todayIst()) throw new BusinessError("The new end date cannot be in the past.");
      const lastDispatch = active.map((l) => asIso(l.dispatchedAt)).filter(Boolean).sort().at(-1);
      if (d.newEndDate < asIso(c.startDate)! || (lastDispatch && d.newEndDate < lastDispatch)) throw new BusinessError("The new end date is before the machines went out.");
    }
    for (const l of active) {
      const booking = await tx.rentalBooking.findUnique({ where: { contractLineId: l.id } });
      if (extending) await assertFree(tx, l.machine, addDays(oldEnd, 1), d.newEndDate, booking ? [booking.id] : []);
      if (booking) await tx.rentalBooking.update({ where: { id: booking.id }, data: { toDate: toDate(d.newEndDate)! } });
    }
    const seq = (await tx.rentalAmendment.count({ where: { contractId: id } })) + 1;
    await tx.rentalAmendment.create({ data: { contractId: id, seq, kind: extending ? "EXTENSION" : "EARLY_END", oldEndDate: c.currentEndDate, newEndDate: toDate(d.newEndDate)!, reason: d.reason, byId: ctx.user?.id, byName: ctx.user?.name } });
    await tx.rentalContract.update({ where: { id }, data: { currentEndDate: toDate(d.newEndDate)!, updatedById: ctx.user?.id } });
    await refreshMachineStatus(tx, active.map((l) => l.machineId));
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "RentalContract", entityId: id, label: `${c.docNo} amendment A${seq}`, before: { endDate: oldEnd }, after: { endDate: d.newEndDate, reason: d.reason } }, tx);
    return { seq };
  });
}

// ── Deposit & closing ─────────────────────────────────────────

export async function recordDeposit(ctx: ServiceCtx, id: string, input: z.input<typeof depositSchema>) {
  const d = depositSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    if (c.status === "CANCELLED") throw new BusinessError("This contract is cancelled.");
    const amt = new Decimal(d.amount);
    if (amt.lte(0)) throw new BusinessError("Enter an amount more than zero.");
    const held = new Decimal(c.depositReceived.toString()).sub(c.depositRefunded.toString()).sub(c.damageDeducted.toString());
    const data: Record<string, unknown> = {};
    if (d.action === "RECEIVE") Object.assign(data, { depositReceived: amt.add(c.depositReceived.toString()).toFixed(2), depositReceivedOn: toDate(d.date), depositRef: emptyToNull(d.ref) ?? c.depositRef });
    else {
      if (amt.gt(held)) throw new BusinessError(`Only ₹${held.toFixed(2)} of deposit is held.`);
      if (d.action === "REFUND") {
        const open = await tx.damageAssessment.findFirst({ where: { contractId: id, status: "ASSESSED" } });
        if (open && amt.eq(held)) throw new BusinessError("A damage charge is still open. Bill it, deduct it from the deposit or waive it before refunding the full deposit.");
        Object.assign(data, { depositRefunded: amt.add(c.depositRefunded.toString()).toFixed(2), depositRefundedOn: toDate(d.date) });
      } else {
        const ids = d.damageIds ?? [];
        if (!ids.length) throw new BusinessError("Pick the damage charges to deduct.");
        await tx.damageAssessment.updateMany({ where: { id: { in: ids }, contractId: id, status: "ASSESSED" }, data: { status: "DEDUCTED" } });
        Object.assign(data, { damageDeducted: amt.add(c.damageDeducted.toString()).toFixed(2) });
      }
    }
    await tx.rentalContract.update({ where: { id }, data });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "RentalContract", entityId: id, label: `${c.docNo} deposit`, after: { action: d.action.toLowerCase(), amount: d.amount, date: d.date, ref: d.ref } }, tx);
  });
}

export async function waiveDamage(ctx: ServiceCtx, damageId: string) {
  const dmg = await prisma.damageAssessment.findFirst({ where: { id: damageId, companyId: ctx.companyId } });
  if (!dmg || dmg.status !== "ASSESSED") throw new BusinessError("Only open damage charges can be waived.");
  await prisma.damageAssessment.update({ where: { id: damageId }, data: { status: "WAIVED" } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "RentalContract", entityId: dmg.contractId, label: "Damage charge waived", before: { charge: dmg.chargeAmount.toString() }, after: { status: "WAIVED" } });
}

/** What still blocks closing a contract, in plain words (empty = can close). */
export async function closingBlockers(tx: Tx, contractId: string): Promise<string[]> {
  const c = await tx.rentalContract.findUniqueOrThrow({ where: { id: contractId }, include: { lines: { include: { machine: true } } } });
  const out: string[] = [];
  const out1 = c.lines.filter((l) => l.status === "DISPATCHED" || l.status === "BOOKED");
  if (out1.length) out.push(`Machines not returned: ${out1.map((l) => l.machine.code).join(", ")}.`);
  const unbilled = c.lines.filter((l) => l.status === "RETURNED" && (!l.billedUpTo || l.billedUpTo < l.returnedAt!));
  if (unbilled.length) out.push(`Rent not fully invoiced for ${unbilled.map((l) => l.machine.code).join(", ")}. Run rental invoicing.`);
  const minDue = c.lines.filter((l) => l.status === "RETURNED" && !l.minChargeBilled && l.dispatchedAt && l.returnedAt && daysInclusive(asIso(l.dispatchedAt)!, asIso(l.returnedAt)!) < c.minDays);
  if (minDue.length) out.push(`Minimum-period charge not invoiced for ${minDue.map((l) => l.machine.code).join(", ")}.`);
  const drafts = await tx.salesDoc.count({ where: { rentalContractId: contractId, docType: "TI", status: "DRAFT" } });
  if (drafts) out.push(`${drafts} invoice draft${drafts > 1 ? "s" : ""} not posted.`);
  const openDamage = await tx.damageAssessment.count({ where: { contractId, status: "ASSESSED" } });
  if (openDamage) out.push("Damage charges are still open (bill, deduct or waive).");
  const held = new Decimal(c.depositReceived.toString()).sub(c.depositRefunded.toString()).sub(c.damageDeducted.toString());
  if (held.gt(0)) out.push(`Deposit of ₹${held.toFixed(2)} still held. Refund it or deduct damages.`);
  return out;
}

export async function closeContract(ctx: ServiceCtx, id: string) {
  return prisma.$transaction(async (tx) => {
    const c = await loadContract(tx, ctx, id);
    assertTransition("contract", c.status, "CLOSED");
    const blockers = await closingBlockers(tx, id);
    if (blockers.length) throw new BusinessError(`Cannot close yet. ${blockers.join(" ")}`);
    await tx.rentalContract.update({ where: { id }, data: { status: "CLOSED", closedAt: new Date(), updatedById: ctx.user?.id } });
    await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "RentalContract", entityId: id, label: `Rental contract ${c.docNo}`, before: { status: c.status }, after: { status: "CLOSED" } }, tx);
  });
}

/** Daily reminders: returns due soon and overdue returns go to rental managers (once per line per day). */
export async function returnReminders(companyId: string, today = todayIst()) {
  const soon = toDate(addDays(today, 2))!;
  const lines = await prisma.rentalContractLine.findMany({
    where: { status: "DISPATCHED", contract: { companyId, status: "ACTIVE", currentEndDate: { lte: soon } } },
    include: { contract: true, machine: true },
  });
  let n = 0;
  for (const l of lines) {
    const end = asIso(l.contract.currentEndDate)!;
    const overdue = end < today;
    const title = `${overdue ? "Overdue return" : "Return due"}: ${l.machine.code} · ${l.contract.docNo}`;
    const already = await prisma.notification.findFirst({ where: { companyId, entityId: l.contract.id, title, createdAt: { gte: toDate(today)! } } });
    if (already) continue;
    await notifyRole(prisma, companyId, "rental_manager", { title, body: `${l.contract.customerName} · due ${end.split("-").reverse().join("-")}. Arrange pick-up or extend the contract.`, href: `/rent/contracts/${l.contract.id}`, entity: "RentalContract", entityId: l.contract.id, kind: overdue ? "overdue" : "attention", dueAt: l.contract.currentEndDate });
    n++;
  }
  return n;
}
