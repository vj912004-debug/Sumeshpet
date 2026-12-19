import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { getWorkingContext } from "@/server/context";
import { can } from "@/lib/permissions";
import { formatDocNo, DOC_TYPES } from "@/lib/number-series";
import { NumberSeriesView } from "./number-series-view";

export const metadata: Metadata = { title: "Number series" };

export default async function NumberSeriesPage() {
  const me = await requirePagePermission("settings.number-series", "view");
  const ctx = await getWorkingContext(me);
  const series = await prisma.numberSeries.findMany({
    where: { companyId: me.companyId, fyId: ctx.fy?.id },
    include: { fy: true, branch: true },
    orderBy: { docType: "asc" },
  });
  return (
    <NumberSeriesView
      fyCode={ctx.fy?.code ?? ""}
      canEdit={can(me.permissions, "settings.number-series", "edit")}
      rows={series.map((s) => ({
        id: s.id, docType: s.docType, label: DOC_TYPES[s.docType as keyof typeof DOC_TYPES]?.label ?? s.docType,
        prefix: s.prefix, pattern: s.pattern, padding: s.padding, lastValue: s.lastValue, fyCode: s.fy.code, branchCode: s.branch?.code ?? null,
        next: formatDocNo(s.pattern, { prefix: s.prefix, fy: s.fy.code, branch: s.branch?.code ?? null, seq: s.lastValue + 1, padding: s.padding }),
      }))}
    />
  );
}
