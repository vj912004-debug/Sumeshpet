import "server-only";
import { prisma } from "../db";
import { addDays, todayIst } from "@/lib/dates";
import { can } from "@/lib/permissions";
import type { CurrentUser } from "../session";

const OPEN_CALL = ["OPEN", "SCHEDULED", "IN_PROGRESS"];
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

export type DeskLink = { key: string; label: string; sub?: string; href: string; tone: "danger" | "attention" | "info" | "neutral"; date?: Date | null };
export type Desk = { key: "rent" | "serve" | "tech"; title: string; items: DeskLink[]; counts: { label: string; value: number; href: string; tone: DeskLink["tone"] }[] };

/** Live Rent / Serve / Technician desks for the Today page, each gated by permission. */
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

  let cockpit = null;
  if (can(user.permissions, "rent.fleet") && can(user.permissions, "serve.call")) {
    const rent = desks.find((d) => d.key === "rent");
    const serve = desks.find((d) => d.key === "serve");
    cockpit = { onRent: rent?.counts[0]?.value ?? 0, fleet: rent?.counts[2]?.value ?? 0, openCalls: serve?.counts[0]?.value ?? 0 };
  }
  return { desks, cockpit };
}
