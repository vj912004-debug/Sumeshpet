import "server-only";
import { prisma } from "../db";
import { addDays, todayIst } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { STAGE_LABEL } from "@/lib/make";
import type { CurrentUser } from "../session";
import { peopleDesk } from "./people";
import { LEAVE_TYPES } from "@/lib/people";

const OPEN_CALL = ["OPEN", "SCHEDULED", "IN_PROGRESS"];
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

export type DeskLink = { key: string; label: string; sub?: string; href: string; tone: "danger" | "attention" | "info" | "neutral"; date?: Date | null };
export type Desk = { key: "rent" | "serve" | "tech" | "make" | "buy" | "money" | "people" | "tender"; title: string; items: DeskLink[]; counts: { label: string; value: number; href: string; tone: DeskLink["tone"] }[] };

/** Live Rent / Serve / Technician desks for the Today page, each gated by permission. */
const D = (v: { toString(): string } | null | undefined) => Number(v?.toString() ?? 0);

/** Production, purchase/stores and accounts desks (Phase 3). */
async function loadDesksP3(user: CurrentUser): Promise<Desk[]> {
  const companyId = user.companyId;
  const today = todayIst();
  const t0 = day(today);
  const in7 = day(addDays(today, 7));
  const p = user.permissions;
  const out: Desk[] = [];

  if (can(p, "make.work-order")) {
    const [late, wip, released, qcPending, outside] = await Promise.all([
      prisma.workOrder.findMany({ where: { companyId, status: { in: ["RELEASED", "IN_PROGRESS"] }, dueDate: { lt: in7 } }, select: { id: true, docNo: true, description: true, dueDate: true, customerName: true }, orderBy: { dueDate: "asc" }, take: 5 }),
      prisma.workOrder.count({ where: { companyId, status: "IN_PROGRESS" } }),
      prisma.workOrder.count({ where: { companyId, status: "RELEASED" } }),
      prisma.qcInspection.count({ where: { companyId, status: "PENDING" } }),
      prisma.productionJobCard.findMany({ where: { workOrder: { companyId }, outsourced: true, sentOn: { not: null }, receivedOn: null }, select: { id: true, stage: true, vendorName: true, sentOn: true, workOrderId: true, workOrder: { select: { docNo: true } } }, take: 4 }),
    ]);
    out.push({
      key: "make", title: "Production desk",
      counts: [
        { label: "In production", value: wip, href: "/make/work-orders", tone: "info" },
        { label: "Released, not started", value: released, href: "/make/work-orders", tone: released > 0 ? "attention" : "neutral" },
        { label: "QC pending", value: qcPending, href: "/make/qc", tone: qcPending > 0 ? "attention" : "neutral" },
        { label: "Out for job work", value: outside.length, href: "/make/job-cards", tone: "neutral" },
      ],
      items: [
        ...late.map((w) => ({ key: `w${w.id}`, label: `${w.docNo} · ${w.description}`, sub: `${w.customerName ?? "Stock"} · ${w.dueDate && w.dueDate < t0 ? "late" : "due this week"}`, href: `/make/work-orders/${w.id}`, tone: (w.dueDate && w.dueDate < t0 ? "danger" : "attention") as DeskLink["tone"], date: w.dueDate })),
        ...outside.map((j) => ({ key: `j${j.id}`, label: `${STAGE_LABEL[j.stage] ?? j.stage} at ${j.vendorName ?? "vendor"}`, sub: `${j.workOrder.docNo} · job work`, href: `/make/work-orders/${j.workOrderId}`, tone: "neutral" as const, date: j.sentOn })),
      ],
    });
  }

  if (["buy.po", "buy.grn", "buy.stock", "buy.indent"].some((m) => can(p, m, "create"))) {
    const [indents, openPo, toQc, mismatch, gatePasses, balances, items] = await Promise.all([
      prisma.purchaseDoc.count({ where: { companyId, docType: "IND", status: { in: ["APPROVED", "PARTIALLY_CONVERTED"] } } }),
      prisma.purchaseDoc.findMany({ where: { companyId, docType: "PO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } }, select: { id: true, docNo: true, vendorName: true, requiredBy: true }, orderBy: { requiredBy: "asc" }, take: 40 }),
      prisma.qcInspection.count({ where: { companyId, status: "PENDING", kind: "INCOMING" } }),
      can(p, "buy.bill") ? prisma.purchaseDoc.count({ where: { companyId, docType: "BILL", matchStatus: "MISMATCH", status: { notIn: ["CANCELLED", "APPROVED"] } } }) : Promise.resolve(0),
      prisma.stockDoc.findMany({ where: { companyId, docType: "GATEPASS", status: "POSTED", returnable: true, returnedAt: null, expectedReturn: { lte: in7 } }, select: { id: true, docNo: true, partyName: true, expectedReturn: true }, orderBy: { expectedReturn: "asc" }, take: 4 }),
      prisma.stockBalance.groupBy({ by: ["itemId"], where: { companyId }, _sum: { qty: true } }),
      prisma.item.findMany({ where: { companyId, isActive: true, reorderLevel: { not: null } }, select: { id: true, reorderLevel: true } }),
    ]);
    const onHand = new Map(balances.map((b) => [b.itemId, D(b._sum.qty)]));
    const low = items.filter((i) => (onHand.get(i.id) ?? 0) <= D(i.reorderLevel)).length;
    const latePo = openPo.filter((o) => o.requiredBy && o.requiredBy < t0);
    out.push({
      key: "buy", title: "Purchase & stores desk",
      counts: [
        { label: "Indents to buy", value: indents, href: "/buy/indents", tone: indents > 0 ? "attention" : "neutral" },
        { label: "Open POs", value: openPo.length, href: "/buy/purchase-orders", tone: "info" },
        { label: "Incoming QC", value: toQc, href: "/make/qc", tone: toQc > 0 ? "attention" : "neutral" },
        { label: "Below reorder", value: low, href: "/make/mrp", tone: low > 0 ? "danger" : "neutral" },
        ...(mismatch > 0 ? [{ label: "Bills not matching", value: mismatch, href: "/buy/bills", tone: "danger" as const }] : []),
      ],
      items: [
        ...latePo.slice(0, 4).map((o) => ({ key: `p${o.id}`, label: `${o.vendorName ?? "Vendor"} — delivery late`, sub: o.docNo, href: `/buy/purchase-orders/${o.id}`, tone: "danger" as const, date: o.requiredBy })),
        ...gatePasses.map((g) => ({ key: `g${g.id}`, label: `${g.partyName ?? "Gate pass"} to return material`, sub: `${g.docNo} · returnable gate pass`, href: `/buy/stock?tab=gatepasses`, tone: (g.expectedReturn && g.expectedReturn < t0 ? "danger" : "attention") as DeskLink["tone"], date: g.expectedReturn })),
      ],
    });
  }

  if (can(p, "money.receipt") || can(p, "money.ledger")) {
    const [overdue, pendingIrn, billsDue, unmatched, draftTi] = await Promise.all([
      prisma.salesDoc.findMany({ where: { companyId, docType: "TI", status: { in: ["APPROVED", "SENT"] }, dueDate: { lt: t0 } }, select: { id: true, docNo: true, customerName: true, grandTotal: true, paidAmount: true, dueDate: true }, orderBy: { dueDate: "asc" }, take: 30 }),
      prisma.salesDoc.count({ where: { companyId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] }, einvoiceStatus: { in: ["PENDING", "FAILED"] } } }),
      can(p, "money.payment") ? prisma.purchaseDoc.findMany({ where: { companyId, docType: "BILL", status: "APPROVED", dueDate: { lte: in7 } }, select: { netPayable: true, paidAmount: true } }) : Promise.resolve([]),
      can(p, "money.bank") ? prisma.bankStatementLine.count({ where: { statement: { companyId }, status: { in: ["UNMATCHED", "SUGGESTED"] } } }) : Promise.resolve(0),
      prisma.salesDoc.count({ where: { companyId, docType: "TI", status: "DRAFT" } }),
    ]);
    const od = overdue.filter((d) => D(d.grandTotal) - D(d.paidAmount) > 0.5);
    const odAmt = od.reduce((s, d) => s + D(d.grandTotal) - D(d.paidAmount), 0);
    const payDue = billsDue.reduce((s, b) => s + Math.max(0, D(b.netPayable) - D(b.paidAmount)), 0);
    const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
    out.push({
      key: "money", title: "Accounts desk",
      counts: [
        { label: `Overdue · ${inr(odAmt)}`, value: od.length, href: "/money/ageing", tone: od.length > 0 ? "danger" : "neutral" },
        { label: "IRN pending", value: pendingIrn, href: "/money/gst", tone: pendingIrn > 0 ? "danger" : "neutral" },
        { label: "Invoices to post", value: draftTi, href: "/money/invoices?status=DRAFT", tone: draftTi > 0 ? "attention" : "neutral" },
        { label: "Bank lines to match", value: unmatched, href: "/money/bank", tone: unmatched > 0 ? "attention" : "neutral" },
        ...(payDue > 0 ? [{ label: `Bills due 7 days · ${inr(payDue)}`, value: billsDue.length, href: "/money/ageing", tone: "attention" as const }] : []),
      ],
      items: od.slice(0, 5).map((d) => ({ key: `o${d.id}`, label: `${d.customerName} · ${inr(D(d.grandTotal) - D(d.paidAmount))}`, sub: `${d.docNo} · overdue`, href: `/money/invoices/${d.id}`, tone: "danger" as const, date: d.dueDate })),
    });
  }
  return out;
}

export async function loadDesks(user: CurrentUser): Promise<{ desks: Desk[]; cockpit: { onRent: number; fleet: number; openCalls: number } | null }> {
  const companyId = user.companyId;
  const today = todayIst();
  const t0 = day(today);
  const in3 = day(addDays(today, 3));
  const in7 = day(addDays(today, 7));
  const in30 = day(addDays(today, 30));
  const now = new Date();
  const desks: Desk[] = [];

  if (can(user.permissions, "rent.fleet") || can(user.permissions, "rent.contract")) {
    const [returns, dispatches, idle, fleet, onRent] = await Promise.all([
      prisma.rentalContractLine.findMany({
        where: { status: "DISPATCHED", contract: { companyId, endDate: { lte: in7 } } },
        select: { id: true, contract: { select: { id: true, docNo: true, customerName: true, endDate: true } }, machine: { select: { code: true } } },
        orderBy: { contract: { endDate: "asc" } }, take: 6,
      }),
      prisma.rentalContractLine.findMany({
        where: { status: "BOOKED", contract: { companyId, status: { in: ["CONFIRMED", "ACTIVE"] }, startDate: { lte: in3 } } },
        select: { id: true, contract: { select: { id: true, docNo: true, customerName: true, startDate: true } }, machine: { select: { code: true } } },
        orderBy: { contract: { startDate: "asc" } }, take: 6,
      }),
      prisma.rentalMachine.count({ where: { companyId, isActive: true, status: "AVAILABLE" } }),
      prisma.rentalMachine.count({ where: { companyId, isActive: true } }),
      prisma.rentalMachine.count({ where: { companyId, isActive: true, status: { in: ["ON_RENT", "IN_TRANSIT"] } } }),
    ]);
    desks.push({
      key: "rent", title: "Rental desk",
      counts: [
        { label: "On hire", value: onRent, href: "/rent/fleet", tone: "info" },
        { label: "Idle", value: idle, href: "/rent/fleet", tone: idle > 0 ? "attention" : "neutral" },
        { label: "Fleet", value: fleet, href: "/rent/fleet", tone: "neutral" },
      ],
      items: [
        ...returns.map((l) => ({ key: `r${l.id}`, label: `${l.machine.code} back from ${l.contract.customerName}`, sub: `${l.contract.docNo} · ${l.contract.endDate < t0 ? "overdue return" : "return due"}`, href: `/rent/contracts/${l.contract.id}`, tone: (l.contract.endDate < t0 ? "danger" : "attention") as DeskLink["tone"], date: l.contract.endDate })),
        ...dispatches.map((l) => ({ key: `d${l.id}`, label: `Dispatch ${l.machine.code} to ${l.contract.customerName}`, sub: `${l.contract.docNo} · starts`, href: `/rent/contracts/${l.contract.id}`, tone: (l.contract.startDate < t0 ? "danger" : "info") as DeskLink["tone"], date: l.contract.startDate })),
      ],
    });
  }

  if (can(user.permissions, "serve.call")) {
    const [visits, breached, openCalls, toVerify, oilAlerts, renewals, claims] = await Promise.all([
      prisma.serviceVisit.findMany({
        where: { companyId, status: { in: ["PLANNED", "IN_PROGRESS"] }, plannedDate: { lte: t0 } },
        select: { id: true, docNo: true, status: true, plannedDate: true, callId: true, call: { select: { customerName: true, siteCity: true } } },
        orderBy: { plannedDate: "asc" }, take: 6,
      }),
      prisma.serviceCall.count({ where: { companyId, status: { in: OPEN_CALL }, OR: [{ resolutionDueAt: { lt: now } }, { respondedAt: null, responseDueAt: { lt: now } }] } }),
      prisma.serviceCall.count({ where: { companyId, status: { in: OPEN_CALL } } }),
      prisma.siteReport.count({ where: { companyId, status: "SUBMITTED" } }),
      prisma.customerEquipment.count({ where: { companyId, isActive: true, oilVerdict: "FAIL" } }),
      can(user.permissions, "serve.amc")
        ? prisma.amcContract.findMany({ where: { companyId, status: "ACTIVE", endDate: { lte: in30 } }, select: { id: true, docNo: true, customerName: true, endDate: true, renewalQuoteId: true }, orderBy: { endDate: "asc" }, take: 4 })
        : Promise.resolve([]),
      can(user.permissions, "serve.expense", "approve") ? prisma.expenseClaim.count({ where: { companyId, status: "SUBMITTED" } }) : Promise.resolve(0),
    ]);
    desks.push({
      key: "serve", title: "Service desk",
      counts: [
        { label: "Open calls", value: openCalls, href: "/serve/calls", tone: "info" },
        { label: "SLA breached", value: breached, href: "/serve/calls", tone: breached > 0 ? "danger" : "neutral" },
        { label: "Reports to verify", value: toVerify, href: "/serve/site-reports", tone: toVerify > 0 ? "attention" : "neutral" },
        { label: "Oil alerts", value: oilAlerts, href: "/serve/equipment", tone: oilAlerts > 0 ? "danger" : "neutral" },
        ...(claims > 0 ? [{ label: "Claims to approve", value: claims, href: "/serve/expenses", tone: "attention" as const }] : []),
      ],
      items: [
        ...visits.map((v) => ({ key: `v${v.id}`, label: `${v.call.customerName}${v.call.siteCity ? ` · ${v.call.siteCity}` : ""}`, sub: `${v.docNo} · ${v.status === "IN_PROGRESS" ? "on site" : v.plannedDate < t0 ? "visit overdue" : "visit today"}`, href: `/serve/calls?id=${v.callId}`, tone: (v.plannedDate < t0 && v.status === "PLANNED" ? "danger" : "info") as DeskLink["tone"], date: v.plannedDate })),
        ...renewals.map((a) => ({ key: `a${a.id}`, label: `Renew AMC · ${a.customerName}`, sub: `${a.docNo} · ${a.renewalQuoteId ? "renewal quote sent" : "expires"}`, href: `/serve/amc?id=${a.id}`, tone: "attention" as const, date: a.endDate })),
      ],
    });
  }

  const tech = await prisma.technician.findFirst({ where: { companyId, userId: user.id, isActive: true }, select: { id: true } });
  if (tech) {
    const jobs = await prisma.serviceVisit.findMany({
      where: { companyId, status: { in: ["PLANNED", "IN_PROGRESS"] }, plannedDate: { lte: in3 }, OR: [{ leadTechnicianId: tech.id }, { technicianIds: { has: tech.id } }] },
      select: { id: true, docNo: true, plannedDate: true, status: true, call: { select: { customerName: true, siteCity: true } } },
      orderBy: { plannedDate: "asc" }, take: 6,
    });
    desks.push({
      key: "tech", title: "My jobs",
      counts: [],
      items: jobs.map((j) => ({ key: `j${j.id}`, label: `${j.call.customerName}${j.call.siteCity ? ` · ${j.call.siteCity}` : ""}`, sub: `${j.docNo} · ${j.status === "IN_PROGRESS" ? "on site" : "planned"}`, href: "/tech", tone: (j.plannedDate < t0 ? "danger" : "info") as DeskLink["tone"], date: j.plannedDate })),
    });
  }

  desks.push(...(await loadDesksP3(user)));
  // the role's own desk first
  const primary: Record<string, Desk["key"]> = { accounts: "money", production: "make", purchase: "buy", stores: "buy", qc: "make", rental_manager: "rent", service_manager: "serve", technician: "tech" };

  const pd = await peopleDesk(user);
  if (pd) {
    const runDone = pd.run && ["APPROVED", "POSTED", "PAID"].includes(pd.run.status);
    desks.push({
      key: "people", title: "People desk",
      counts: [
        { label: "Not marked today", value: pd.unmarkedToday, href: "/people/attendance", tone: pd.unmarkedToday > 0 ? "attention" : "neutral" },
        { label: "Leave to approve", value: pd.pendingLeave.length, href: "/people/attendance?tab=leave", tone: pd.pendingLeave.length > 0 ? "attention" : "neutral" },
      ],
      items: [
        ...(can(user.permissions, "people.payroll") && !runDone ? [{ key: "payroll", label: pd.run ? `Finish payroll ${pd.run.docNo}` : `Run payroll for ${pd.lastPeriod}`, sub: pd.run ? `Status: ${pd.run.status.toLowerCase()}` : "Salaries are paid by the 7th", href: pd.run ? `/people/payroll?id=${pd.run.id}` : "/people/payroll?new=1", tone: "attention" as const }] : []),
        ...pd.pendingLeave.map((l) => ({ key: `l${l.id}`, label: `${l.name}: ${LEAVE_TYPES[l.type]?.label ?? l.type}, ${l.days} day${l.days === 1 ? "" : "s"}`, sub: l.from === l.to ? l.from : `${l.from} to ${l.to}`, href: "/people/attendance?tab=leave", tone: "info" as const, date: day(l.from) })),
      ],
    });
  }

  if (can(user.permissions, "sell.tender")) {
    const [due, bgs, emd] = await Promise.all([
      prisma.tender.findMany({ where: { companyId, status: "PREPARING", dueDate: { lte: in7 } }, select: { id: true, tenderNo: true, title: true, dueDate: true }, orderBy: { dueDate: "asc" }, take: 5 }),
      prisma.tender.findMany({ where: { companyId, bgExpiry: { lte: in30, gte: t0 }, emdRefundedOn: null, status: { not: "CANCELLED" } }, select: { id: true, tenderNo: true, bgNo: true, bgExpiry: true }, orderBy: { bgExpiry: "asc" }, take: 3 }),
      prisma.tender.count({ where: { companyId, status: { in: ["LOST", "CANCELLED"] }, emdAmount: { gt: 0 }, emdRefundedOn: null, NOT: { emdMode: "EXEMPT" } } }),
    ]);
    if (due.length || bgs.length || emd) desks.push({
      key: "tender", title: "Tenders",
      counts: [
        { label: "Due in 7 days", value: due.length, href: "/sell/tenders", tone: due.length ? "attention" : "neutral" },
        { label: "EMD to recover", value: emd, href: "/sell/tenders", tone: emd ? "danger" : "neutral" },
      ],
      items: [
        ...due.map((t) => ({ key: `t${t.id}`, label: `${t.tenderNo}: ${t.title}`, sub: t.dueDate < t0 ? "bid date passed" : "bid due", href: `/sell/tenders?id=${t.id}`, tone: (t.dueDate < t0 ? "danger" : "attention") as DeskLink["tone"], date: t.dueDate })),
        ...bgs.map((t) => ({ key: `b${t.id}`, label: `BG ${t.bgNo} expiring`, sub: t.tenderNo, href: `/sell/tenders?id=${t.id}`, tone: "attention" as const, date: t.bgExpiry })),
      ],
    });
  }

  const first = primary[user.roleKey];
  if (first) desks.sort((a, b) => Number(b.key === first) - Number(a.key === first));

  let cockpit = null;
  if (can(user.permissions, "rent.fleet") && can(user.permissions, "serve.call")) {
    const rent = desks.find((d) => d.key === "rent");
    const serve = desks.find((d) => d.key === "serve");
    cockpit = { onRent: rent?.counts[0]?.value ?? 0, fleet: rent?.counts[2]?.value ?? 0, openCalls: serve?.counts[0]?.value ?? 0 };
  }
  return { desks, cockpit };
}
