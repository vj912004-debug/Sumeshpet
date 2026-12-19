import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { payables, receivables, retentions } from "@/server/queries/money";
import { can } from "@/lib/permissions";
import { AgeingView } from "@/components/money/ageing-view";

export const metadata: Metadata = { title: "Receivables & ageing" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await requirePagePermission("money.receipt", "view");
  const showAp = can(me.permissions, "money.payment", "view");
  const [ar, ap, rt, company] = await Promise.all([
    receivables(me.companyId), showAp ? payables(me.companyId) : null, retentions(me.companyId),
    prisma.company.findUniqueOrThrow({ where: { id: me.companyId }, select: { legalName: true } }),
  ]);
  return <AgeingView ar={ar} ap={ap} rt={rt} companyName={company.legalName} show={{ ar: true, ap: showAp }} />;
}
