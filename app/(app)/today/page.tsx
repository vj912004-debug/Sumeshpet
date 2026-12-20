import Link from "next/link";
import type { Metadata } from "next";
import { AlarmClock, ArrowRight, CalendarCheck2, CheckCircle2, Clock, Factory, FileCheck2, Gavel, HardHat, Users, IndianRupee, ShoppingCart, Truck, Wrench } from "lucide-react";
import { loadDesks } from "@/server/queries/today";
import { receivables } from "@/server/queries/money";
import { requireUser } from "@/server/session";
import { prisma } from "@/server/db";
import { getWorkingContext } from "@/server/context";
import { can, OWNER_ROLE } from "@/lib/permissions";
import { formatDate, formatDateTime, formatINRCompact, istDateParts } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatTile } from "@/components/ui/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Timeline } from "@/components/ui/timeline";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { DOC_MODULE, DOC_ROUTE } from "@/lib/config";
import { withRevision } from "@/lib/number-series";
import { PURCHASE_ROUTE, type PurchaseDocType } from "@/lib/purchase";

export const metadata: Metadata = { title: "Today" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const VERB: Record<string, string> = { create: "created", update: "updated", status: "changed status of", convert: "converted", cancel: "cancelled", approve: "approved", reject: "rejected", attach: "attached a file to", detach: "removed a file from", import: "imported", print: "printed", send: "sent", delete: "deleted" };
const ENTITY_NAME: Record<string, string> = { SalesDoc: "document", Customer: "customer", Item: "item", Vendor: "vendor", Lead: "lead", User: "user", RentalMachine: "rental machine", RentalContract: "rental contract", RentalChallan: "challan", ServiceCall: "service call", ServiceVisit: "visit", SiteReport: "site report", LabReport: "lab report", CustomerEquipment: "equipment", AmcContract: "AMC", ExpenseClaim: "expense claim", Technician: "technician" };
const DESK_ICON = { rent: Truck, serve: Wrench, tech: HardHat, make: Factory, buy: ShoppingCart, money: IndianRupee, people: Users, tender: Gavel } as const;
const TONE_TEXT = { danger: "text-danger", attention: "text-accent-text", info: "text-info", neutral: "text-subtle" } as const;
const KIND_ICON = { overdue: AlarmClock, attention: Clock, success: CheckCircle2, info: CalendarCheck2 } as const;

export default async function TodayPage() {
  const user = await requireUser();
  const ctx = await getWorkingContext(user);
  const [tasks, activity] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id, readAt: null }, orderBy: [{ dueAt: "asc" }], take: 12 }),
    prisma.auditLog.findMany({ where: { companyId: user.companyId }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const now = new Date();
  const today = istDateParts(now);
  const isToday = (d: Date | null) => {
    if (!d) return true;
    const p = istDateParts(d);
    return p.year === today.year && p.month === today.month && p.day === today.day;
  };
  const overdue = tasks.filter((t) => t.dueAt && t.dueAt < now && !isToday(t.dueAt));
  const dueToday = tasks.filter((t) => isToday(t.dueAt));
  const later = tasks.filter((t) => t.dueAt && t.dueAt > now && !isToday(t.dueAt));
  const isOwner = user.roleKey === OWNER_ROLE;

  const sellModules = Object.entries(DOC_MODULE).filter(([t, m]) => t !== "LEAD" && can(user.permissions, m)).map(([t]) => t);
  const buyTypes = (Object.keys(PURCHASE_ROUTE) as PurchaseDocType[]).filter((t) => can(user.permissions, t === "IND" ? "buy.indent" : t === "BILL" ? "buy.bill" : t === "GRN" ? "buy.grn" : "buy.po", "approve"));
  const docHref = (t: string, id: string) => (PURCHASE_ROUTE[t as PurchaseDocType] ?? DOC_ROUTE[t]) + `/${id}`;
  const in7 = new Date(now.getTime() + 7 * 86400000);
  const [approvals, expiring, followUps] = await Promise.all([
    can(user.permissions, "sell.quotation", "approve") || can(user.permissions, "sell.sales-order", "approve") || buyTypes.length > 0 || isOwner
      ? prisma.approvalRequest.findMany({ where: { companyId: user.companyId, status: "PENDING", docType: { in: [...sellModules, ...buyTypes] }, ...(isOwner ? {} : { approverRoleKey: user.roleKey }) }, orderBy: { createdAt: "asc" }, take: 8 })
      : Promise.resolve([]),
    can(user.permissions, "sell.quotation")
      ? prisma.salesDoc.findMany({ where: { companyId: user.companyId, docType: "QTN", status: { in: ["APPROVED", "SENT"] }, validUntil: { lte: in7 } }, orderBy: { validUntil: "asc" }, take: 6, select: { id: true, docNo: true, revision: true, customerName: true, validUntil: true, grandTotal: true } })
      : Promise.resolve([]),
    can(user.permissions, "sell.lead")
      ? prisma.lead.count({ where: { companyId: user.companyId, stage: { notIn: ["WON", "LOST"] }, nextFollowUpAt: { lte: now }, ...(isOwner ? {} : { ownerId: user.id }) } })
      : Promise.resolve(0),
  ]);
  const { desks, cockpit } = await loadDesks(user);
  const [orderBook, ar] = isOwner
    ? await Promise.all([
        prisma.salesDoc.aggregate({ where: { companyId: user.companyId, docType: "SO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } }, _sum: { grandTotal: true }, _count: true }),
        receivables(user.companyId),
      ])
    : [null, null];
  const ar60 = ar ? ar.summary.buckets.filter((b) => b.bucket === "61–90" || b.bucket === "90+").reduce((s, b) => s + Number(b.amount), 0) : 0;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-mono text-xs text-subtle">{formatDate(now)} · {ctx.branch?.name} · FY {ctx.fy?.code}</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">{greeting()}, {user.name.split(" ")[0]}.</h1>
          <p className="text-sm text-muted">
            {dueToday.length + overdue.length === 0 ? "Nothing urgent on your desk." : <>You have <b className="text-foreground">{dueToday.length}</b> item{dueToday.length === 1 ? "" : "s"} due today{overdue.length > 0 && <> and <b className="text-danger">{overdue.length} overdue</b></>}.</>}
          </p>
        </div>
        <Badge tone="ink">{user.roleName}</Badge>
      </div>

      {isOwner && (
        <section aria-label="Owner cockpit preview" className="mb-5">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-sm font-semibold">Cockpit</h2>
            <span className="text-xs text-subtle">live · trends arrive with the full cockpit in Phase 4</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link href="/sell/sales-orders" className="rounded-lg focus-visible:outline-2"><StatTile label="Open order book" value={formatINRCompact(Number(orderBook?._sum.grandTotal ?? 0))} deltaLabel={`${orderBook?._count ?? 0} sales orders`} /></Link>
            <Link href="/money/ageing" className="rounded-lg focus-visible:outline-2"><StatTile label="Receivables > 60 days" value={formatINRCompact(ar60)} deltaLabel={`of ${formatINRCompact(Number(ar?.summary.total ?? 0))} outstanding`} tone={ar60 > 0 ? "danger" : "success"} /></Link>
            <Link href="/rent/fleet" className="rounded-lg focus-visible:outline-2"><StatTile label="Fleet on rent · live" value={`${cockpit?.onRent ?? 0} / ${cockpit?.fleet ?? 0}`} deltaLabel="machines" tone="attention" /></Link>
            <Link href="/serve/calls" className="rounded-lg focus-visible:outline-2"><StatTile label="Open service calls · live" value={String(cockpit?.openCalls ?? 0)} tone="success" /></Link>
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader>
            <CardTitle>My day</CardTitle>
            <span className="font-mono text-xs text-subtle">{tasks.length} open</span>
          </CardHeader>
          <CardContent className="p-0">
            {tasks.length === 0 ? (
              <div className="p-4">
                <EmptyState icon={CheckCircle2} title="All clear" description="Approvals, follow-ups, dispatches, returns and visits assigned to you will appear here as they fall due." />
              </div>
            ) : (
              [["Overdue", overdue], ["Due today", dueToday], ["Coming up", later]].map(([label, list]) =>
                (list as typeof tasks).length === 0 ? null : (
                  <div key={label as string}>
                    <p className={cn("border-b border-border bg-surface-2 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider", label === "Overdue" ? "text-danger" : "text-subtle")}>{label as string}</p>
                    <ul>
                      {(list as typeof tasks).map((t) => {
                        const Icon = KIND_ICON[t.kind as keyof typeof KIND_ICON] ?? CalendarCheck2;
                        return (
                          <li key={t.id} className="border-b border-border last:border-0">
                            <Link href={t.href ?? "#"} className="group flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                              <Icon className={cn("size-4 shrink-0", t.kind === "overdue" ? "text-danger" : t.kind === "attention" ? "text-accent-text" : t.kind === "success" ? "text-success" : "text-info")} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">{t.title}</span>
                                {t.body && <span className="block truncate text-xs text-muted">{t.body}</span>}
                              </span>
                              <span className="font-mono text-xs text-subtle">{t.dueAt ? formatDateTime(t.dueAt) : ""}</span>
                              <ArrowRight className="size-3.5 text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ),
              )
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-5">
          {(approvals.length > 0 || expiring.length > 0 || followUps > 0) && (
            <Card>
              <CardHeader><CardTitle>{approvals.length > 0 && expiring.length === 0 && followUps === 0 ? "Approvals" : "Sales desk"}</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {approvals.length > 0 && (
                  <div>
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent-text">Waiting for your approval</p>
                    <ul className="space-y-1">
                      {approvals.map((a) => (
                        <li key={a.id}><Link href={docHref(a.docType, a.docId)} className="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2"><FileCheck2 className="mt-0.5 size-4 shrink-0 text-accent-text" /><span className="min-w-0"><span className="font-mono text-xs">{a.docNo}</span><span className="block text-xs text-muted">{a.reason}</span></span></Link></li>
                      ))}
                    </ul>
                  </div>
                )}
                {expiring.length > 0 && (
                  <div>
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Quotes expiring this week</p>
                    <ul className="space-y-1">
                      {expiring.map((q) => (
                        <li key={q.id}><Link href={`/sell/quotations/${q.id}`} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-2"><span className="font-mono text-xs">{withRevision(q.docNo, q.revision)}</span><span className="min-w-0 flex-1 truncate text-muted">{q.customerName}</span><span className={cn("font-mono text-xs", q.validUntil && q.validUntil < now ? "text-danger" : "text-subtle")}>{formatDate(q.validUntil!)}</span></Link></li>
                      ))}
                    </ul>
                  </div>
                )}
                {followUps > 0 && <Link href="/sell/leads" className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-surface-2"><AlarmClock className="size-4 text-danger" /><span className="flex-1">{followUps} lead follow-up{followUps === 1 ? "" : "s"} overdue</span><ArrowRight className="size-3.5 text-subtle" /></Link>}
              </CardContent>
            </Card>
          )}
          {desks.map((d) => {
            const Icon = DESK_ICON[d.key];
            return (
              <Card key={d.key} data-testid={`desk-${d.key}`}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Icon className="size-4 text-muted" />{d.title}</CardTitle>
                  {d.key === "tech" && <Link href="/tech" className="text-xs font-medium text-accent-text hover:underline">Open app</Link>}
                </CardHeader>
                <CardContent className="space-y-3">
                  {d.counts.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {d.counts.map((c) => (
                        <Link key={c.label} href={c.href} className="rounded-md border border-border px-2.5 py-1.5 hover:bg-surface-2">
                          <span className={cn("block font-mono text-lg font-semibold tabular-nums", c.value > 0 ? TONE_TEXT[c.tone] : "text-subtle")}>{c.value}</span>
                          <span className="block text-[11px] text-muted">{c.label}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {d.items.length === 0 ? (
                    <p className="text-sm text-muted">{d.key === "rent" ? "No dispatches or returns due this week." : d.key === "serve" ? "No visits due today." : d.key === "people" ? "Nothing waiting on HR today." : d.key === "tender" ? "No bids due this week." : "No jobs planned for the next few days."}</p>
                  ) : (
                    <ul className="space-y-0.5">
                      {d.items.map((it) => (
                        <li key={it.key}>
                          <Link href={it.href} className="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2">
                            <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full bg-current", TONE_TEXT[it.tone])} aria-hidden />
                            <span className="min-w-0 flex-1"><span className="block truncate">{it.label}</span><span className="block truncate text-xs text-muted">{it.sub}</span></span>
                            {it.date && <span className={cn("font-mono text-xs", it.tone === "danger" ? "text-danger" : "text-subtle")}>{formatDate(it.date)}</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
          <Card>
            <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
            <CardContent>
              {activity.length === 0 ? (
                <p className="text-sm text-muted">No activity yet.</p>
              ) : (
                <Timeline events={activity.map((a) => ({ id: a.id, at: a.createdAt, who: a.userName ?? "System", what: `${a.action === "login" ? "signed in" : `${VERB[a.action] ?? a.action} ${ENTITY_NAME[a.entity] ?? a.entity}`}${a.label && a.action !== "login" ? ` · ${a.label}` : ""}`, tone: a.action === "create" ? "success" : a.action === "cancel" ? "danger" : "neutral" }))} />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
