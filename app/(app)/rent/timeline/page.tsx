import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadTimeline } from "@/server/queries/rent";
import { addDays, todayIst } from "@/lib/dates";
import { TimelineView } from "@/components/rent/timeline-view";

export const metadata: Metadata = { title: "Bookings timeline" };

export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ from?: string; days?: string }> }) {
  const me = await requirePagePermission("rent.booking", "view");
  const sp = await searchParams;
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : addDays(todayIst(), -14);
  const days = Math.min(180, Math.max(28, Number(sp.days) || 70));
  const data = await loadTimeline(me, from, addDays(from, days - 1));
  return <TimelineView {...data} days={days} today={todayIst()} />;
}
