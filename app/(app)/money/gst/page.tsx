import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { gstReturns } from "@/server/queries/money";
import { addMonths, monthLabel, todayIst } from "@/lib/dates";
import { GstView } from "@/components/money/gst-view";

export const metadata: Metadata = { title: "GST reports" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("money.gst", "view");
  const sp = await searchParams;
  const thisMonth = `${todayIst().slice(0, 7)}-01`;
  const periods = Array.from({ length: 13 }, (_, i) => { const d = addMonths(thisMonth, -i); return { value: d.slice(0, 7), label: monthLabel(d) }; });
  const period = sp.period && /^\d{4}-\d{2}$/.test(sp.period) ? sp.period : periods[0]!.value;
  const data = await gstReturns(me.companyId, period);
  return <GstView data={data} periods={periods.some((p) => p.value === period) ? periods : [{ value: period, label: data.label }, ...periods]} />;
}
