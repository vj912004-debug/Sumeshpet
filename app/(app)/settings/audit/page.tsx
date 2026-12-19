import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { AuditView } from "./audit-view";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage() {
  const me = await requirePagePermission("settings.audit", "view");
  const logs = await prisma.auditLog.findMany({ where: { companyId: me.companyId }, orderBy: { createdAt: "desc" }, take: 1000 });
  return (
    <AuditView
      logs={logs.map((l) => ({
        id: l.id, at: l.createdAt.toISOString(), who: l.userName ?? "System", action: l.action, entity: l.entity, entityId: l.entityId,
        label: l.label ?? "", ip: l.ip ?? "", userAgent: l.userAgent ?? "", diff: (l.diff ?? {}) as Record<string, [unknown, unknown]>,
      }))}
    />
  );
}
