import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadSchedule } from "@/server/queries/serve";
import { addDays, todayIst } from "@/lib/dates";
import { ScheduleView } from "@/components/serve/schedule-view";

export const metadata: Metadata = { title: "Technician schedule" };

export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const me = await requirePagePermission("serve.schedule", "view");
  const { from } = await searchParams;
  const today = todayIst();
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : monday;
  return <ScheduleView data={await loadSchedule(me, start, 14)} />;
}
