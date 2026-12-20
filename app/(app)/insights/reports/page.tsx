import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { REPORTS, paramsLabel, reportByKey, resolveParams } from "@/server/reports/catalog";
import { canRunReport } from "@/server/reports/access";
import { ReportsView } from "@/components/insights/reports-view";

export const metadata: Metadata = { title: "Reports" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("insights.reports", "view");
  const sp = await searchParams;
  const allowed = REPORTS.filter((r) => canRunReport(me.permissions, r));
  const def = sp.r ? reportByKey(sp.r) : undefined;
  const active = def && canRunReport(me.permissions, def) ? def : null;
  const params = active ? resolveParams(active, { from: sp.from, to: sp.to, asOf: sp.asOf, period: sp.period }) : null;
  const [result, filters, schedules] = await Promise.all([
    active && params ? active.run(me.companyId, params).catch((e: Error) => ({ columns: [], rows: [], note: `Could not run the report: ${e.message}` })) : null,
    prisma.savedFilter.findMany({ where: { companyId: me.companyId, path: "/insights/reports", OR: [{ userId: me.id }, { shared: true }] }, orderBy: { name: "asc" }, select: { id: true, name: true, query: true, shared: true, userId: true } }),
    prisma.scheduledReport.findMany({ where: { companyId: me.companyId, reportKey: { not: "owner-briefing" }, ...(me.roleKey === "owner" ? {} : { createdById: me.id }) }, orderBy: { name: "asc" } }),
  ]);
  return (
    <ReportsView
      reports={allowed.map((r) => ({ key: r.key, name: r.name, group: r.group, description: r.description, params: r.params }))}
      active={active ? { key: active.key, name: active.name, description: active.description, params: active.params, label: paramsLabel(active, params!) } : null}
      values={params} result={result}
      filters={filters.map((f) => ({ ...f, mine: f.userId === me.id }))}
      schedules={schedules.map((s) => ({ id: s.id, name: s.name, reportKey: s.reportKey, frequency: s.frequency, dayOf: s.dayOf, hour: s.hour, recipients: s.recipients, nextRunAt: s.nextRunAt?.toISOString() ?? null, lastRunAt: s.lastRunAt?.toISOString() ?? null, lastStatus: s.lastStatus, createdByName: s.createdByName, isActive: s.isActive }))}
      perms={{ export: can(me.permissions, "insights.reports", "export"), schedule: can(me.permissions, "insights.reports", "create"), owner: me.roleKey === "owner" }}
    />
  );
}
