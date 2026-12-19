import "server-only";
import Decimal from "decimal.js";
import { prisma } from "../db";
import { isFieldHidden, can } from "@/lib/permissions";
import { addDays, asIso, diffDays, todayIst, monthStart, monthEnd, addMonths } from "@/lib/dates";
import { machineStateOn, utilisation, type Block, type MachineState } from "@/lib/availability";
import { BUSINESS_CONFIG } from "@/lib/config";
import { getChain } from "../services/chain";
import { closingBlockers } from "../services/rentals";
import { contractPlan, previewRun, type RunPreviewRow } from "../services/rental-billing";
import { loadExtras } from "./record";
import type { CurrentUser } from "../session";

const d = (x: Date | null | undefined) => asIso(x) ?? null;
const s = (x: Decimal.Value | null | undefined) => (x == null ? "0" : new Decimal(x.toString()).toFixed(2));
const cityOf = (j: unknown) => ((j ?? {}) as { city?: string }).city ?? "";

// ── Fleet ─────────────────────────────────────────────────────

export type FleetRow = {
  id: string; code: string; name: string; serialNo: string; itemId: string | null; itemName: string | null; capacityLph: number | null; stages: number | null; mounting: string | null;
  yearOfMfg: number | null; purchaseDate: string | null; purchaseCost: string | null; location: string; hourMeter: string; isActive: boolean; notes: string | null; qrToken: string;
  state: MachineState; monthRate: string | null;
  current: { contractId: string; docNo: string; customerName: string; city: string; until: string; overdue: boolean } | null;
  next: { from: string; to: string; label: string; kind: string; contractId: string | null } | null;
  openJob: { id: string; docNo: string; kind: string; to: string; atSite: boolean } | null;
  util90: number; idleDays: number | null; idle: boolean;
};

async function fleetRows(user: CurrentUser, ids?: string[]): Promise<FleetRow[]> {
  const today = todayIst();
  const hideCost = isFieldHidden(user.permissions, "RentalMachine", "purchaseCost");
  const machines = await prisma.rentalMachine.findMany({
    where: { companyId: user.companyId, ...(ids ? { id: { in: ids } } : {}) },
    include: { item: { include: { rateCard: true } }, bookings: { where: { isActive: true, toDate: { gte: new Date(`${addDays(today, -400)}T00:00:00Z`) } } }, lines: { include: { contract: true } }, maintenance: { where: { status: "OPEN" } } },
    orderBy: { code: "asc" },
  });
  const from90 = addDays(today, -89);
  return machines.map((m) => {
    const blocks: Block[] = m.bookings.map((b) => ({ id: b.id, machineId: b.machineId, fromDate: d(b.fromDate)!, toDate: d(b.toDate)!, kind: b.kind, label: b.label }));
    const lines = m.lines.filter((l) => l.status !== "CANCELLED").map((l) => ({ status: l.status, dispatchedAt: d(l.dispatchedAt), returnedAt: d(l.returnedAt) }));
    const state = machineStateOn(today, { isActive: m.isActive }, blocks, lines, BUSINESS_CONFIG.reserveHorizonDays);
    const cur = m.lines.find((l) => l.status === "DISPATCHED");
    const nextB = m.bookings.filter((b) => d(b.fromDate)! > today && b.contractLineId !== cur?.id).sort((a, b) => +a.fromDate - +b.fromDate)[0];
    const job = m.maintenance[0];
    const lastReturn = m.lines.map((l) => d(l.returnedAt)).filter(Boolean).sort().pop() ?? null;
    const idleDays = state === "AVAILABLE" ? diffDays(lastReturn ?? d(m.purchaseDate) ?? d(m.createdAt)!, today) : null;
    return {
      id: m.id, code: m.code, name: m.name, serialNo: m.serialNo, itemId: m.itemId, itemName: m.item?.name ?? null, capacityLph: m.capacityLph, stages: m.stages, mounting: m.mounting,
      yearOfMfg: m.yearOfMfg, purchaseDate: d(m.purchaseDate), purchaseCost: hideCost ? null : s(m.purchaseCost), location: m.location, hourMeter: m.hourMeter.toString(), isActive: m.isActive, notes: m.notes, qrToken: m.qrToken,
      state, monthRate: m.item?.rateCard ? s(m.item.rateCard.monthRate) : null,
      current: cur ? { contractId: cur.contractId, docNo: cur.contract.docNo, customerName: cur.contract.customerName, city: cityOf(cur.contract.siteAddress), until: d(cur.contract.currentEndDate)!, overdue: d(cur.contract.currentEndDate)! < today } : null,
      next: nextB ? { from: d(nextB.fromDate)!, to: d(nextB.toDate)!, label: nextB.label, kind: nextB.kind, contractId: nextB.contractId } : null,
      openJob: job ? { id: job.id, docNo: job.docNo, kind: job.kind, to: d(job.toDate)!, atSite: job.atSite } : null,
      util90: utilisation(lines, from90, today).pct, idleDays, idle: idleDays !== null && idleDays >= BUSINESS_CONFIG.idleFlagDays,
    };
  });
}

export async function loadFleet(user: CurrentUser) {
  const rows = await fleetRows(user);
  const rentalItems = await prisma.item.findMany({ where: { companyId: user.companyId, type: "RENTAL", isActive: true }, include: { rateCard: true }, orderBy: { name: "asc" } });
  return {
    rows,
    items: rentalItems.map((i) => ({ id: i.id, code: i.code, name: i.name, rateCard: i.rateCard ? { dayRate: s(i.rateCard.dayRate), weekRate: s(i.rateCard.weekRate), monthRate: s(i.rateCard.monthRate), floorMonthRate: s(i.rateCard.floorMonthRate), minDays: i.rateCard.minDays, depositAmount: s(i.rateCard.depositAmount), operatorDayRate: s(i.rateCard.operatorDayRate), defaultBasis: i.rateCard.defaultBasis } : null })),
  };
}

export async function loadMachine(user: CurrentUser, id: string) {
  const [row] = await fleetRows(user, [id]);
  if (!row) return null;
  const hideJobCost = isFieldHidden(user.permissions, "MaintenanceJob", "cost");
  const today = todayIst();
  const [bookings, jobs, lines, extras] = await Promise.all([
    prisma.rentalBooking.findMany({ where: { machineId: id, isActive: true, toDate: { gte: new Date(`${addDays(today, -120)}T00:00:00Z`) } }, orderBy: { fromDate: "asc" } }),
    prisma.maintenanceJob.findMany({ where: { machineId: id }, include: { spares: true }, orderBy: { fromDate: "desc" }, take: 30 }),
    prisma.rentalContractLine.findMany({ where: { machineId: id, status: { not: "CANCELLED" } }, include: { contract: true }, orderBy: { contract: { startDate: "desc" } }, take: 30 }),
    loadExtras(user.companyId, ["RentalMachine", "MaintenanceJob"], [id], 100, user.permissions),
  ]);
  const billed = await prisma.salesDocLine.groupBy({ by: ["rentalLineId"], where: { rentalLineId: { in: lines.map((l) => l.id) }, doc: { status: { notIn: ["DRAFT", "CANCELLED"] } } }, _sum: { taxableAmount: true } });
  const revenue = billed.reduce((a, b) => a.add(b._sum.taxableAmount?.toString() ?? "0"), new Decimal(0));
  return {
    machine: row,
    bookings: bookings.map((b) => ({ id: b.id, from: d(b.fromDate)!, to: d(b.toDate)!, kind: b.kind, label: b.label, contractId: b.contractId, maintenanceJobId: b.maintenanceJobId })),
    jobs: jobs.map((j) => ({
      id: j.id, docNo: j.docNo, kind: j.kind, status: j.status, from: d(j.fromDate)!, to: d(j.toDate)!, atSite: j.atSite, description: j.description, workDone: j.workDone,
      cost: hideJobCost ? null : s(new Decimal(j.labourCost.toString()).add(j.otherCost.toString()).add(j.spares.reduce((a, x) => a.add(new Decimal(x.qty.toString()).mul(x.unitCost.toString())), new Decimal(0)))),
    })),
    history: lines.map((l) => ({ lineId: l.id, contractId: l.contractId, docNo: l.contract.docNo, customerName: l.contract.customerName, city: cityOf(l.contract.siteAddress), status: l.status, from: d(l.dispatchedAt) ?? d(l.contract.startDate)!, to: d(l.returnedAt) ?? d(l.contract.currentEndDate)!, rate: s(l.rate) })),
    revenue: revenue.toFixed(2),
    canSeeCost: !isFieldHidden(user.permissions, "RentalMachine", "purchaseCost"),
    ...extras,
  };
}

// ── Timeline ──────────────────────────────────────────────────

export type TimelineBlock = { id: string; machineId: string; from: string; to: string; kind: string; label: string; contractId: string | null; lineStatus: string | null; contractStatus: string | null; editable: boolean };

export async function loadTimeline(user: CurrentUser, from: string, to: string) {
  const machines = await fleetRows(user);
  const bookings = await prisma.rentalBooking.findMany({
    where: { companyId: user.companyId, isActive: true, fromDate: { lte: new Date(`${to}T00:00:00Z`) }, toDate: { gte: new Date(`${from}T00:00:00Z`) } },
    orderBy: { fromDate: "asc" },
  });
  const lineIds = bookings.map((b) => b.contractLineId).filter((x): x is string => !!x);
  const lines = new Map((await prisma.rentalContractLine.findMany({ where: { id: { in: lineIds } }, include: { contract: { select: { status: true } } } })).map((l) => [l.id, l]));
  const blocks: TimelineBlock[] = bookings.map((b) => {
    const l = b.contractLineId ? lines.get(b.contractLineId) : undefined;
    return {
      id: b.id, machineId: b.machineId, from: d(b.fromDate)!, to: d(b.toDate)!, kind: b.kind, label: b.label, contractId: b.contractId,
      lineStatus: l?.status ?? null, contractStatus: l?.contract.status ?? null,
      editable: b.kind === "CONTRACT" && !!l && ["CONFIRMED", "ACTIVE"].includes(l.contract.status) && l.status !== "RETURNED",
    };
  });
  const future = await prisma.rentalBooking.findMany({ where: { companyId: user.companyId, isActive: true, toDate: { gte: new Date(`${addDays(todayIst(), -1)}T00:00:00Z`) } } });
  const allBlocks: Block[] = future.map((b) => ({ id: b.id, machineId: b.machineId, fromDate: d(b.fromDate)!, toDate: d(b.toDate)!, kind: b.kind, label: b.label }));
  return { machines: machines.filter((m) => m.isActive), blocks, allBlocks, from, to, canExtend: can(user.permissions, "rent.contract", "edit"), canBook: can(user.permissions, "rent.contract", "create") };
}

// ── Contracts ─────────────────────────────────────────────────

export type ContractRow = { id: string; docNo: string; docDate: string; customerName: string; city: string; startDate: string; endDate: string; status: string; machines: string; monthValue: string; deposit: string; overdue: boolean; billedUpTo: string | null };

export async function loadContracts(user: CurrentUser): Promise<ContractRow[]> {
  const today = todayIst();
  const rows = await prisma.rentalContract.findMany({ where: { companyId: user.companyId }, include: { lines: { include: { machine: { select: { code: true } } } } }, orderBy: [{ docDate: "desc" }, { docNo: "desc" }], take: 1000 });
  return rows.map((c) => {
    const active = c.lines.filter((l) => l.status !== "CANCELLED");
    const billed = active.map((l) => d(l.billedUpTo)).filter((x): x is string => !!x).sort()[0] ?? null;
    return {
      id: c.id, docNo: c.docNo, docDate: d(c.docDate)!, customerName: c.customerName, city: cityOf(c.siteAddress), startDate: d(c.startDate)!, endDate: d(c.currentEndDate)!, status: c.status,
      machines: active.map((l) => l.machine.code).join(", "), monthValue: s(active.reduce((a, l) => a.add(l.rate.toString()), new Decimal(0))), deposit: s(c.depositAmount),
      overdue: c.status === "ACTIVE" && d(c.currentEndDate)! < today && active.some((l) => l.status === "DISPATCHED"), billedUpTo: billed,
    };
  });
}

export async function loadContract(user: CurrentUser, id: string) {
  const c = await prisma.rentalContract.findFirst({
    where: { id, companyId: user.companyId },
    include: { lines: { include: { machine: true }, orderBy: { lineNo: "asc" } }, amendments: { orderBy: { seq: "asc" } }, challans: { include: { lines: true }, orderBy: { docDate: "asc" } }, damages: { orderBy: { createdAt: "asc" } } },
  });
  if (!c) return null;
  const today = todayIst();
  const hideMargin = isFieldHidden(user.permissions, "RentalContract", "margin");
  const [chain, invoices, jobs, blockers, extras, accrued] = await Promise.all([
    getChain(c.id, "RC"),
    prisma.salesDoc.findMany({ where: { rentalContractId: c.id, docType: "TI" }, select: { id: true, docNo: true, docDate: true, status: true, taxableTotal: true, grandTotal: true, periodFrom: true, periodTo: true }, orderBy: { docDate: "asc" } }),
    prisma.maintenanceJob.findMany({ where: { contractId: c.id }, include: { spares: true } }),
    ["ACTIVE", "CONFIRMED"].includes(c.status) ? closingBlockers(prisma, c.id) : Promise.resolve([] as string[]),
    loadExtras(user.companyId, "RentalContract", [c.id], 200, user.permissions),
    c.status === "ACTIVE" ? contractPlan(prisma, c.id, d(c.startDate)!, today, today).then((r) => r.plan) : Promise.resolve(null),
  ]);
  const posted = invoices.filter((i) => !["DRAFT", "CANCELLED"].includes(i.status));
  const revenue = posted.reduce((a, i) => a.add(i.taxableTotal.toString()), new Decimal(0));
  const maintCost = jobs.reduce((a, j) => a.add(j.labourCost.toString()).add(j.otherCost.toString()).add(j.spares.reduce((x, sp) => x.add(new Decimal(sp.qty.toString()).mul(sp.unitCost.toString())), new Decimal(0))), new Decimal(0));
  const damageRecovered = c.damages.filter((x) => ["BILLED", "DEDUCTED"].includes(x.status)).reduce((a, x) => a.add(x.chargeAmount.toString()), new Decimal(0));
  const cost = maintCost.add(c.transportCost.toString());
  const pnl = hideMargin ? null : {
    revenue: revenue.toFixed(2), deducted: s(c.damageDeducted), transportCost: s(c.transportCost), maintenanceCost: maintCost.toFixed(2), damageRecovered: damageRecovered.toFixed(2),
    margin: revenue.add(c.damageDeducted.toString()).sub(cost).toFixed(2),
    marginPct: revenue.gt(0) ? revenue.add(c.damageDeducted.toString()).sub(cost).div(revenue).mul(100).toFixed(1) : null,
  };
  const held = new Decimal(c.depositReceived.toString()).sub(c.depositRefunded.toString()).sub(c.damageDeducted.toString());
  const perm = (a: "edit" | "approve" | "cancel" | "create") => can(user.permissions, "rent.contract", a);
  return {
    contract: {
      id: c.id, docNo: c.docNo, docDate: d(c.docDate)!, status: c.status, customerId: c.customerId, customerName: c.customerName, billingGstin: c.billingGstin, contactName: c.contactName,
      billingAddress: c.billingAddress as Record<string, string | null>, siteAddress: c.siteAddress as Record<string, string | null>, placeOfSupply: c.placeOfSupply, isInterState: c.isInterState,
      customerPoNo: c.customerPoNo, customerPoDate: d(c.customerPoDate), startDate: d(c.startDate)!, endDate: d(c.endDate)!, currentEndDate: d(c.currentEndDate)!, billingBasis: c.billingBasis, minDays: c.minDays,
      depositAmount: s(c.depositAmount), depositReceived: s(c.depositReceived), depositReceivedOn: d(c.depositReceivedOn), depositRef: c.depositRef, depositRefunded: s(c.depositRefunded), depositRefundedOn: d(c.depositRefundedOn), damageDeducted: s(c.damageDeducted), depositHeld: held.toFixed(2),
      transportCharges: s(c.transportCharges), transportBilled: c.transportBilled, operatorRequired: c.operatorRequired, operatorDayRate: s(c.operatorDayRate), terms: c.terms, notes: c.notes,
      confirmedAt: c.confirmedAt?.toISOString() ?? null, closedAt: c.closedAt?.toISOString() ?? null, cancelledReason: c.cancelledReason, overdue: c.status === "ACTIVE" && d(c.currentEndDate)! < today && c.lines.some((l) => l.status === "DISPATCHED"),
    },
    lines: c.lines.map((l) => ({ id: l.id, machineId: l.machineId, machineCode: l.machine.code, machineName: l.machine.name, serialNo: l.machine.serialNo, hourMeter: l.machine.hourMeter.toString(), description: l.description, rate: s(l.rate), status: l.status, dispatchedAt: d(l.dispatchedAt), returnedAt: d(l.returnedAt), billedUpTo: d(l.billedUpTo), minChargeBilled: l.minChargeBilled })),
    amendments: c.amendments.map((a) => ({ id: a.id, seq: a.seq, kind: a.kind, oldEndDate: d(a.oldEndDate)!, newEndDate: d(a.newEndDate)!, reason: a.reason, byName: a.byName, at: a.createdAt.toISOString() })),
    challans: c.challans.map((ch) => ({ id: ch.id, docType: ch.docType, docNo: ch.docNo, docDate: d(ch.docDate)!, vehicleNo: ch.vehicleNo, transporter: ch.transporter, lrNo: ch.lrNo, driverName: ch.driverName, lines: ch.lines.map((x) => ({ id: x.id, machineLabel: x.machineLabel, hourMeter: x.hourMeter?.toString() ?? null, condition: x.condition, remarks: x.remarks })) })),
    damages: c.damages.map((x) => ({ id: x.id, description: x.description, repairEstimate: s(x.repairEstimate), chargeAmount: s(x.chargeAmount), status: x.status, invoiceId: x.invoiceId, machineCode: c.lines.find((l) => l.id === x.contractLineId)?.machine.code ?? "" })),
    invoices: invoices.map((i) => ({ id: i.id, docNo: i.docNo, docDate: d(i.docDate)!, status: i.status, taxable: s(i.taxableTotal), total: s(i.grandTotal), periodFrom: d(i.periodFrom), periodTo: d(i.periodTo) })),
    accrued: accrued ? { taxable: accrued.taxable, lines: accrued.lines.map((l) => ({ kind: l.kind, description: l.description, amount: l.rate })) } : null,
    chain, blockers, pnl, ...extras,
    perms: { edit: perm("edit"), approve: perm("approve"), cancel: perm("cancel"), billing: can(user.permissions, "rent.billing", "create"), serviceCall: can(user.permissions, "serve.call", "create") },
  };
}
export type ContractDetail = NonNullable<Awaited<ReturnType<typeof loadContract>>>;

/** Masters for the contract editor: customers, fleet with blocks, terms. */
export async function loadContractEditorData(user: CurrentUser, contractId?: string) {
  const [customers, fleet, terms, blocks] = await Promise.all([
    prisma.customer.findMany({ where: { companyId: user.companyId, isActive: true }, include: { addresses: { where: { isActive: true } }, contacts: { where: { isActive: true } } }, orderBy: { name: "asc" } }),
    prisma.rentalMachine.findMany({ where: { companyId: user.companyId, isActive: true }, include: { item: { include: { rateCard: true } } }, orderBy: { code: "asc" } }),
    prisma.termsTemplate.findFirst({ where: { companyId: user.companyId, kind: "RENTAL", isActive: true } }),
    prisma.rentalBooking.findMany({ where: { companyId: user.companyId, isActive: true, toDate: { gte: new Date(`${addDays(todayIst(), -30)}T00:00:00Z`) } } }),
  ]);
  const own = contractId ? (await prisma.rentalBooking.findMany({ where: { contractId }, select: { id: true } })).map((b) => b.id) : [];
  return {
    customers: customers.map((c) => ({ id: c.id, name: c.name, code: c.code, addresses: c.addresses.map((a) => ({ id: a.id, label: a.label, kind: a.kind, city: a.city, stateCode: a.stateCode, isDefaultBilling: a.isDefaultBilling, isDefaultShipping: a.isDefaultShipping })), contacts: c.contacts.map((p) => ({ id: p.id, name: p.name, isPrimary: p.isPrimary })) })),
    machines: fleet.map((m) => ({ id: m.id, code: m.code, name: m.name, itemName: m.item?.name ?? "", rateCard: m.item?.rateCard ? { dayRate: s(m.item.rateCard.dayRate), weekRate: s(m.item.rateCard.weekRate), monthRate: s(m.item.rateCard.monthRate), floorMonthRate: s(m.item.rateCard.floorMonthRate), minDays: m.item.rateCard.minDays, depositAmount: s(m.item.rateCard.depositAmount), operatorDayRate: s(m.item.rateCard.operatorDayRate) } : null })),
    blocks: blocks.filter((b) => !own.includes(b.id)).map((b): Block => ({ id: b.id, machineId: b.machineId, fromDate: d(b.fromDate)!, toDate: d(b.toDate)!, kind: b.kind, label: b.label })),
    defaultTerms: terms?.body ?? "",
  };
}
export type ContractEditorData = Awaited<ReturnType<typeof loadContractEditorData>>;

export async function loadContractInput(user: CurrentUser, id: string) {
  const c = await prisma.rentalContract.findFirst({ where: { id, companyId: user.companyId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!c) return null;
  return {
    status: c.status, docNo: c.docNo,
    input: {
      id: c.id, docDate: d(c.docDate)!, customerId: c.customerId, billingAddressId: c.billingAddressId, siteAddressId: c.siteAddressId, contactId: c.contactId ?? "", customerPoNo: c.customerPoNo ?? "", customerPoDate: d(c.customerPoDate) ?? "",
      startDate: d(c.startDate)!, endDate: d(c.endDate)!, billingBasis: c.billingBasis as "DAY" | "WEEK" | "MONTH", minDays: c.minDays, depositAmount: s(c.depositAmount), transportCharges: s(c.transportCharges),
      transportCost: isFieldHidden(user.permissions, "RentalContract", "margin") ? "0" : s(c.transportCost), operatorRequired: c.operatorRequired, operatorDayRate: s(c.operatorDayRate), terms: c.terms ?? "", notes: c.notes ?? "",
      sourceQuoteId: c.sourceQuoteId, lines: c.lines.map((l) => ({ id: l.id, machineId: l.machineId, rate: s(l.rate), description: l.description })),
    },
  };
}

// ── Billing ───────────────────────────────────────────────────

export async function loadBilling(user: CurrentUser, period?: string) {
  const today = todayIst();
  const from = period && /^\d{4}-\d{2}$/.test(period) ? `${period}-01` : addMonths(monthStart(today), -1);
  const to = monthEnd(from) < today ? monthEnd(from) : today;
  const [preview, runs, drafts] = await Promise.all([
    from <= today ? previewRun(user.companyId, from, to) : Promise.resolve([] as RunPreviewRow[]),
    prisma.rentalInvoiceRun.findMany({ where: { companyId: user.companyId }, orderBy: { createdAt: "desc" }, take: 24 }),
    prisma.salesDoc.findMany({ where: { companyId: user.companyId, docType: "TI", kind: "RENTAL", status: "DRAFT" }, select: { id: true, docNo: true, docDate: true, customerName: true, grandTotal: true, billingRef: true, rentalContractId: true }, orderBy: { docNo: "asc" } }),
  ]);
  return {
    period: from.slice(0, 7), from, to,
    preview: preview.map((p) => ({ contractId: p.contractId, docNo: p.docNo, customerName: p.customerName, siteCity: p.siteCity, status: p.status, draftExists: p.draftExists, taxable: p.plan.taxable, lines: p.plan.lines.map((l) => ({ kind: l.kind, description: l.description, amount: l.rate, note: l.billingNote })) })),
    runs: runs.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), period: `${d(r.periodFrom)} – ${d(r.periodTo)}`, trigger: r.trigger, byName: r.byName, invoices: r.invoices, total: s(r.totalValue), skipped: (r.skipped ?? []) as { contractNo: string; reason: string }[] })),
    drafts: drafts.map((x) => ({ id: x.id, docNo: x.docNo, docDate: d(x.docDate)!, customerName: x.customerName, total: s(x.grandTotal), ref: x.billingRef ?? "", contractId: x.rentalContractId })),
    perms: { generate: can(user.permissions, "rent.billing", "create"), post: can(user.permissions, "rent.billing", "approve") },
  };
}
export type BillingData = Awaited<ReturnType<typeof loadBilling>>;
