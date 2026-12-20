import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { OWNER_ROLE } from "@/lib/permissions";
import { BackupsView } from "./backups-view";

export const metadata: Metadata = { title: "Backups" };

export default async function BackupsPage() {
  const me = await requirePagePermission("settings.backup", "view");
  const rows = await prisma.backupRecord.findMany({ where: { OR: [{ companyId: me.companyId }, { companyId: null }] }, orderBy: { createdAt: "desc" }, take: 120 });
  return (
    <BackupsView
      isOwner={me.roleKey === OWNER_ROLE}
      rows={rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), trigger: r.trigger, status: r.status, fileName: r.fileName, sizeBytes: r.sizeBytes === null ? null : Number(r.sizeBytes), finishedAt: r.finishedAt?.toISOString() ?? null, error: r.error, by: r.requestedByName, hasFile: !!r.storageKey }))}
    />
  );
}
