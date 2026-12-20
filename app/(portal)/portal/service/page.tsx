import type { Metadata } from "next";
import { requirePortalUser } from "@/server/session";
import { portalCalls, portalEquipment } from "@/server/queries/portal";
import { ServicePortal } from "@/components/portal/service-portal";

export const metadata: Metadata = { title: "Service" };

export default async function Page() {
  const p = await requirePortalUser();
  const [calls, equipment] = await Promise.all([portalCalls(p), portalEquipment(p)]);
  return <ServicePortal calls={calls.map((c) => ({ ...c, reportedAt: c.reportedAt.toISOString(), resolvedAt: c.resolvedAt?.toISOString() ?? null, visits: c.visits.map((v) => ({ ...v, plannedDate: v.plannedDate.toISOString() })) }))} equipment={equipment.map((e) => ({ id: e.id, label: `${e.name}${e.serialNo ? ` · ${e.serialNo}` : ""}` }))} />;
}
