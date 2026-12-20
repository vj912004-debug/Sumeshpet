import Decimal from "decimal.js";
import { prisma } from "../db";
import { addDays, isoDate, todayIst } from "@/lib/dates";
import { cashFlowForecast, lastMonths, monthlySeries, pctChange, sameDaysLastMonth, slaPct, type CashFlowItem } from "@/lib/insights";
import { payables, receivables } from "./money";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const num = (v: Decimal.Value | { toString(): string } | null | undefined) => D(v).toNumber();

/** Cash and bank balances (debit positive) from posted vouchers plus opening balances. */
async function cashPosition(companyId: string, asOf: string) {
  const accts = await prisma.ledgerAccount.findMany({ where: { companyId, isGroup: false, kind: { in: ["BANK", "CASH"] }, isActive: true }, select: { id: true, name: true, kind: true, openingBalance: true } });
  const sums = await prisma.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: accts.map((a) => a.id) }, entry: { companyId, status: "POSTED", date: { lte: day(asOf) } } }, _sum: { debit: true, credit: true } });
  const rows = accts.map((a) => { const s = sums.find((x) => x.accountId === a.id); return { name: a.name, kind: a.kind!, balance: D(a.openingBalance).add(D(s?._sum.debit)).sub(D(s?._sum.credit)).toNumber() }; });
  return { rows, total: rows.reduce((s, r) => s + r.balance, 0) };
}

/** Owner cockpit: one read of the whole business. Values are rupees (numbers) for charts. */
export async function cockpit(companyId: string, asOf = todayIst()) {
  const months = lastMonths(asOf, 12);
  const monthStart = `${asOf.slice(0, 7)}-01`;
  const prev = sameDaysLastMonth(asOf);
  const from12 = `${months[0]}-01`;

  const [invoices, creditNotes, orders, quotes, rec, pay, cash, machines, calls, callsDue, runs] = await Promise.all([
    prisma.salesDoc.findMany({ where: { companyId, docType: "TI", status: { in: ["APPROVED", "SENT"] }, docDate: { gte: day(from12), lte: day(asOf) } }, select: { docDate: true, taxableTotal: true, kind: true } }),
    prisma.salesDoc.findMany({ where: { companyId, docType: "CN", status: { in: ["APPROVED", "SENT"] }, docDate: { gte: day(from12), lte: day(asOf) } }, select: { docDate: true, taxableTotal: true, kind: true } }),
    prisma.salesDoc.findMany({ where: { companyId, docType: "SO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } }, select: { id: true, docNo: true, customerName: true, taxableTotal: true, deliveryDate: true, milestones: { select: { amount: true, status: true, dueDays: true, kind: true } }, docDate: true } }),
    prisma.salesDoc.findMany({ where: { companyId, docType: "QTN", status: { in: ["SENT", "APPROVED"] } }, select: { taxableTotal: true } }),
    receivables(companyId, asOf),
    payables(companyId, asOf),
    cashPosition(companyId, asOf),
    prisma.rentalMachine.groupBy({ by: ["status"], where: { companyId, isActive: true }, _count: true }),
    prisma.serviceCall.count({ where: { companyId, status: { notIn: ["CLOSED", "CANCELLED", "RESOLVED"] } } }),
    prisma.serviceCall.findMany({ where: { companyId, resolvedAt: { gte: day(addDays(asOf, -90)) } }, select: { resolvedAt: true, resolutionDueAt: true, respondedAt: true, responseDueAt: true } }),
    prisma.payrollRun.findMany({ where: { companyId, status: { not: "CANCELLED" } }, orderBy: { period: "desc" }, take: 3, select: { period: true, net: true, status: true } }),
  ]);

  // Sales: net of credit notes, by month and business line
  const salesRows = [
    ...invoices.map((i) => ({ date: isoDate(i.docDate), amount: i.taxableTotal.toString(), kind: i.kind })),
    ...creditNotes.map((c) => ({ date: isoDate(c.docDate), amount: D(c.taxableTotal).neg().toString(), kind: c.kind })),
  ];
  const lines = ["MACHINE", "SERVICE", "RENTAL", "SPARES"] as const;
  const lineOf = (k: string) => (k === "MACHINE" || k === "SERVICE" || k === "RENTAL" ? k : "SPARES");
  const byLine = Object.fromEntries(lines.map((l) => [l, monthlySeries(salesRows.filter((r) => lineOf(r.kind) === l), months)]));
  const salesTrend = months.map((m, i) => ({ month: m, MACHINE: num(byLine.MACHINE![i]!.value), SERVICE: num(byLine.SERVICE![i]!.value), RENTAL: num(byLine.RENTAL![i]!.value), SPARES: num(byLine.SPARES![i]!.value) }));
  const sumBetween = (f: string, t: string) => salesRows.filter((r) => r.date >= f && r.date <= t).reduce((s, r) => s.add(r.amount), new Decimal(0));
  const mtd = sumBetween(monthStart, asOf);
  const lastMtd = sumBetween(prev.from, prev.to);

  // Order book: open sales orders, value not yet invoiced (pending milestones, else the full taxable value)
  const orderBook = orders.map((o) => {
    const pending = o.milestones.length ? o.milestones.filter((m) => m.status === "PENDING").reduce((s, m) => s.add(D(m.amount)), new Decimal(0)) : D(o.taxableTotal);
    return { id: o.id, docNo: o.docNo, customerName: o.customerName, pending: pending.toNumber(), deliveryDate: o.deliveryDate ? isoDate(o.deliveryDate) : null, late: !!o.deliveryDate && isoDate(o.deliveryDate) < asOf };
  }).filter((o) => o.pending > 0).sort((a, b) => b.pending - a.pending);

  // Fleet
  const fleetCount = (s: string) => machines.find((m) => m.status === s)?._count ?? 0;
  const fleetTotal = machines.reduce((s, m) => s + m._count, 0);
  const onRent = fleetCount("ON_RENT") + fleetCount("IN_TRANSIT");

  // Service SLA over the last 90 days
  const resolvedOnTime = callsDue.filter((c) => c.resolvedAt && c.resolvedAt <= c.resolutionDueAt).length;
  const respondedOnTime = callsDue.filter((c) => c.respondedAt && c.respondedAt <= c.responseDueAt).length;

  // Cash-flow forecast (8 weeks)
  const items: CashFlowItem[] = [
    ...rec.invoices.map((i) => ({ date: i.dueDate, amount: i.balance, kind: "in" as const, source: "Receivables" })),
    ...pay.bills.map((b) => ({ date: b.dueDate, amount: b.balance, kind: "out" as const, source: "Payables" })),
  ];
  const lastNet = runs[0] ? D(runs[0].net) : new Decimal(0);
  if (lastNet.gt(0)) {
    // salaries are paid in the first week of the next month
    for (let i = 0; i < 3; i++) {
      const [y, m] = asOf.split("-").map(Number);
      const payDay = new Date(Date.UTC(y!, m! + i, 7)).toISOString().slice(0, 10);
      if (payDay > asOf) items.push({ date: payDay, amount: lastNet, kind: "out", source: "Payroll" });
    }
  }
  const forecast = cashFlowForecast(cash.total, items, asOf, 8);

  const payDue14 = pay.bills.filter((b) => b.dueDate <= addDays(asOf, 14)).reduce((s, b) => s + Number(b.balance), 0);

  return {
    asOf,
    kpis: {
      salesMtd: mtd.toNumber(), salesLastMtd: lastMtd.toNumber(), salesChangePct: pctChange(mtd, lastMtd),
      orderBook: orderBook.reduce((s, o) => s + o.pending, 0), openOrders: orderBook.length, lateOrders: orderBook.filter((o) => o.late).length,
      pipeline: quotes.reduce((s, q) => s + num(q.taxableTotal), 0), openQuotes: quotes.length,
      receivables: Number(rec.summary.total), overdue: rec.summary.buckets.filter((b) => b.bucket !== "Not due").reduce((s, b) => s + Number(b.amount), 0),
      payables: Number(pay.summary.total), payablesDue14: payDue14,
      cash: cash.total, onRent, fleetTotal, utilisationPct: fleetTotal ? Math.round((onRent / fleetTotal) * 100) : null,
      openCalls: calls, slaResolutionPct: slaPct(resolvedOnTime, callsDue.length), slaResponsePct: slaPct(respondedOnTime, callsDue.length), callsResolved90: callsDue.length,
      lastPayroll: runs[0] ? { period: runs[0].period, net: num(runs[0].net), status: runs[0].status } : null,
    },
    salesTrend,
    ageing: rec.summary.buckets.map((b) => ({ bucket: b.bucket, amount: Number(b.amount) })),
    topDebtors: rec.byCustomer.slice(0, 6).map((c) => ({ customerId: c.customerId, customerName: c.customerName, total: Number(c.total), maxDays: c.maxDays })),
    orderBook: orderBook.slice(0, 8),
    fleet: { onRent, available: fleetCount("AVAILABLE"), maintenance: fleetCount("MAINTENANCE"), booked: fleetCount("BOOKED"), total: fleetTotal },
    cash: cash.rows,
    forecast: { ...forecast, weeks: forecast.weeks.map((w) => ({ ...w, inflow: Number(w.inflow), outflow: Number(w.outflow), closing: Number(w.closing) })), opening: cash.total },
  };
}
export type Cockpit = Awaited<ReturnType<typeof cockpit>>;

/** Everything that happened to one machine, found by serial number (sold machines, fleet units, customer transformers). */
export async function machineHistory(companyId: string, serial: string) {
  const s = serial.trim();
  if (s.length < 2) return null;
  const like = { contains: s, mode: "insensitive" as const };
  const [tcs, equipment, fleet] = await Promise.all([
    prisma.testCertificate.findMany({ where: { companyId, serialNo: like }, orderBy: { testDate: "desc" }, take: 20 }),
    prisma.customerEquipment.findMany({ where: { companyId, serialNo: like }, include: { customer: { select: { id: true, name: true } }, item: { select: { name: true } } }, take: 20 }),
    prisma.rentalMachine.findMany({ where: { companyId, serialNo: like }, take: 20 }),
  ]);
  const serials = [...new Set([...tcs.map((t) => t.serialNo), ...equipment.map((e) => e.serialNo!), ...fleet.map((f) => f.serialNo) ].filter(Boolean))];
  if (!serials.length) return { query: s, matches: [] as string[], events: [], summary: null };
  const exact = serials.find((x) => x.toLowerCase() === s.toLowerCase()) ?? (serials.length === 1 ? serials[0]! : null);
  if (!exact) return { query: s, matches: serials.slice(0, 20), events: [], summary: null };

  const eq = equipment.filter((e) => e.serialNo === exact);
  const fm = fleet.filter((f) => f.serialNo === exact);
  const tc = tcs.filter((t) => t.serialNo === exact);
  const wo = await prisma.workOrder.findMany({ where: { companyId, serialNos: { has: exact } }, select: { id: true, docNo: true, status: true, createdAt: true, soId: true } });
  const eqIds = eq.map((e) => e.id), fmIds = fm.map((f) => f.id);
  const [calls, readings, labs, rentLines, maint, amcs, sos] = await Promise.all([
    prisma.serviceCall.findMany({ where: { companyId, OR: [{ equipmentId: { in: eqIds } }, { rentalMachineId: { in: fmIds } }] }, orderBy: { reportedAt: "desc" }, include: { visits: { select: { docNo: true, plannedDate: true, status: true, report: { select: { id: true, docNo: true, workDone: true } } } } } }),
    prisma.oilReading.findMany({ where: { equipmentId: { in: eqIds } }, orderBy: { takenAt: "desc" }, take: 30 }).catch(() => []),
    prisma.labReport.findMany({ where: { companyId, equipmentId: { in: eqIds } }, orderBy: { docDate: "desc" } }),
    prisma.rentalContractLine.findMany({ where: { machineId: { in: fmIds } }, include: { contract: { select: { id: true, docNo: true, customerName: true, status: true } } }, orderBy: { dispatchedAt: "desc" } }),
    prisma.maintenanceJob.findMany({ where: { machineId: { in: fmIds } }, orderBy: { createdAt: "desc" } }),
    prisma.amcEquipment.findMany({ where: { equipmentId: { in: eqIds } }, include: { contract: { select: { id: true, docNo: true, startDate: true, endDate: true, status: true } } } }).catch(() => []),
    prisma.salesDoc.findMany({ where: { id: { in: wo.map((w) => w.soId).filter(Boolean) as string[] } }, select: { id: true, docNo: true, customerName: true, docDate: true } }),
  ]);

  type Ev = { date: string; kind: string; title: string; detail?: string; href?: string; tone?: "success" | "danger" | "info" | "neutral" };
  const ev: Ev[] = [];
  for (const so of sos) ev.push({ date: isoDate(so.docDate), kind: "Order", title: `Sold on ${so.docNo}`, detail: so.customerName, href: `/sell/sales-orders/${so.id}` });
  for (const w of wo) ev.push({ date: isoDate(w.createdAt), kind: "Production", title: `Work order ${w.docNo}`, detail: w.status, href: `/make/work-orders/${w.id}` });
  for (const t of tc) ev.push({ date: isoDate(t.testDate), kind: "Test", title: `Test certificate ${t.docNo}`, detail: t.result ?? t.status, tone: t.result === "PASS" ? "success" : t.result === "FAIL" ? "danger" : "neutral", href: `/make/qc?tc=${t.id}` });
  for (const e of eq) if (e.commissionedOn) ev.push({ date: isoDate(e.commissionedOn), kind: "Install", title: `Commissioned at ${e.customer.name}`, detail: e.name, href: `/serve/equipment?id=${e.id}` });
  for (const a of amcs) ev.push({ date: isoDate(a.contract.startDate), kind: "AMC", title: `AMC ${a.contract.docNo}`, detail: `to ${isoDate(a.contract.endDate)} · ${a.contract.status}`, href: `/serve/amc?id=${a.contract.id}` });
  for (const c of calls) {
    ev.push({ date: isoDate(c.reportedAt), kind: "Service", title: `Call ${c.docNo}: ${c.description.slice(0, 80)}`, detail: c.status, tone: c.status === "CLOSED" ? "success" : "info", href: `/serve/calls?id=${c.id}` });
    for (const v of c.visits) if (v.report) ev.push({ date: isoDate(v.plannedDate), kind: "Visit", title: `Site report ${v.report.docNo}`, detail: v.report.workDone.slice(0, 100), href: `/serve/site-reports?id=${v.report.id}` });
  }
  for (const l of labs) ev.push({ date: isoDate(l.docDate), kind: "Oil test", title: `Lab report ${l.docNo}`, detail: l.verdict, tone: l.verdict === "FAIL" ? "danger" : l.verdict === "PASS" ? "success" : "info", href: `/serve/lab?id=${l.id}` });
  for (const r of rentLines) {
    if (r.dispatchedAt) ev.push({ date: isoDate(r.dispatchedAt), kind: "Rental", title: `On hire to ${r.contract.customerName}`, detail: r.contract.docNo, href: `/rent/contracts/${r.contract.id}` });
    if (r.returnedAt) ev.push({ date: isoDate(r.returnedAt), kind: "Rental", title: `Returned from ${r.contract.customerName}`, detail: r.contract.docNo, href: `/rent/contracts/${r.contract.id}` });
  }
  for (const m of maint) ev.push({ date: isoDate(m.createdAt), kind: "Workshop", title: `Maintenance ${m.docNo}`, detail: `${m.kind} · ${m.status}`, href: `/rent/fleet?id=${m.machineId}` });
  ev.sort((a, b) => b.date.localeCompare(a.date));

  const e0 = eq[0], f0 = fm[0], t0 = tc[0];
  return {
    query: s, matches: [exact], events: ev,
    summary: {
      serialNo: exact,
      model: t0?.modelName ?? e0?.item?.name ?? f0?.name ?? e0?.name ?? "—",
      owner: e0 ? { id: e0.customer.id, name: e0.customer.name } : null,
      fleet: f0 ? { id: f0.id, name: f0.name, status: f0.status } : null,
      warrantyUntil: e0?.warrantyUntil ? isoDate(e0.warrantyUntil) : null,
      oilVerdict: e0?.oilVerdict ?? null,
      calls: calls.length, readings: readings.length,
    },
  };
}

/** Customer 360: money, machines, rentals, service and portal access for one customer. */
export async function customer360(companyId: string, customerId: string) {
  const today = todayIst();
  const yearAgo = addDays(today, -365);
  const [docs, opening, rentals, calls, equipment, amcs, portalUsers, lastReceipt, quotes] = await Promise.all([
    prisma.salesDoc.findMany({ where: { companyId, customerId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] } }, select: { docType: true, docDate: true, taxableTotal: true, grandTotal: true, paidAmount: true, dueDate: true } }),
    prisma.openingBill.findMany({ where: { companyId, partyType: "CUSTOMER", partyId: customerId }, select: { amount: true, paidAmount: true, dueDate: true } }),
    prisma.rentalContract.count({ where: { companyId, customerId, status: "ACTIVE" } }),
    prisma.serviceCall.findMany({ where: { companyId, customerId }, select: { status: true, reportedAt: true } }),
    prisma.customerEquipment.findMany({ where: { companyId, customerId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, serialNo: true, oilVerdict: true, warrantyUntil: true } }),
    prisma.amcContract.findMany({ where: { companyId, customerId, status: "ACTIVE" }, select: { id: true, docNo: true, endDate: true } }),
    prisma.user.count({ where: { companyId, customerId, isActive: true } }),
    prisma.receipt.findFirst({ where: { companyId, customerId, status: "POSTED" }, orderBy: { date: "desc" }, select: { date: true, amount: true } }),
    prisma.salesDoc.count({ where: { companyId, customerId, docType: "QTN", status: "SENT" } }),
  ]);
  let lifetime = new Decimal(0), last12 = new Decimal(0), outstanding = new Decimal(0), overdue = new Decimal(0);
  for (const d of docs) {
    const v = d.docType === "CN" ? D(d.taxableTotal).neg() : D(d.taxableTotal);
    lifetime = lifetime.add(v);
    if (isoDate(d.docDate) >= yearAgo) last12 = last12.add(v);
    if (d.docType === "TI") { const bal = D(d.grandTotal).sub(D(d.paidAmount)); if (bal.gt(0)) { outstanding = outstanding.add(bal); if (d.dueDate && isoDate(d.dueDate) < today) overdue = overdue.add(bal); } }
  }
  for (const b of opening) { const bal = D(b.amount).sub(D(b.paidAmount)); if (bal.gt(0)) { outstanding = outstanding.add(bal); if (isoDate(b.dueDate) < today) overdue = overdue.add(bal); } }
  return {
    lifetime: lifetime.toNumber(), last12: last12.toNumber(), outstanding: outstanding.toNumber(), overdue: overdue.toNumber(),
    activeRentals: rentals, openCalls: calls.filter((c) => !["CLOSED", "CANCELLED"].includes(c.status)).length, totalCalls: calls.length,
    openQuotes: quotes, portalUsers,
    lastReceipt: lastReceipt ? { date: isoDate(lastReceipt.date), amount: num(lastReceipt.amount) } : null,
    equipment: equipment.map((e) => ({ id: e.id, name: e.name, serialNo: e.serialNo, oilVerdict: e.oilVerdict, warrantyUntil: e.warrantyUntil ? isoDate(e.warrantyUntil) : null })),
    amcs: amcs.map((a) => ({ id: a.id, docNo: a.docNo, endDate: isoDate(a.endDate) })),
  };
}
export type Customer360 = Awaited<ReturnType<typeof customer360>>;
