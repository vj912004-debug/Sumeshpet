import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { todayIst } from "@/lib/dates";
import { TallyView } from "./tally-view";

export const metadata: Metadata = { title: "Tally export" };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function TallyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("money.ledger", "view");
  const sp = await searchParams;
  const today = todayIst();
  const monthStart = `${today.slice(0, 7)}-01`;
  const from = sp.from && ISO.test(sp.from) ? sp.from : monthStart;
  const to = sp.to && ISO.test(sp.to) && sp.to >= from ? sp.to : today;
  const [groups, last] = await Promise.all([
    prisma.journalEntry.groupBy({ by: ["voucherType"], where: { companyId: me.companyId, status: "POSTED", date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, _count: { _all: true } }),
    prisma.auditLog.findMany({ where: { companyId: me.companyId, entity: "TallyExport" }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  return (
    <TallyView
      from={from}
      to={to}
      canExport={can(me.permissions, "money.ledger", "export")}
      counts={Object.fromEntries(groups.map((g) => [g.voucherType, g._count._all]))}
      history={last.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), who: l.userName ?? "—", label: l.label ?? "" }))}
    />
  );
}
