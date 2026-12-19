import "server-only";
import { prisma } from "../db";
import type { PermissionSet } from "@/lib/permissions";
import { isFieldHidden } from "@/lib/permissions";

export type LogRow = { id: string; entityId: string; at: string; who: string; action: string; label: string | null; diff: Record<string, [unknown, unknown]> };
export type AttachmentRow = { id: string; entityId: string; fileName: string; sizeBytes: number; contentType: string; createdAt: string };

/** Audit history + attachments for one or many records of one entity. */
export async function loadExtras(companyId: string, entity: string | string[], entityIds: string[], take = 500, perms?: PermissionSet) {
  const entities = Array.isArray(entity) ? entity : [entity];
  if (entityIds.length === 0) return { logs: [] as LogRow[], attachments: [] as AttachmentRow[] };
  const [logs, atts] = await Promise.all([
    prisma.auditLog.findMany({ where: { companyId, entity: { in: entities }, entityId: { in: entityIds } }, orderBy: { createdAt: "desc" }, take }),
    prisma.attachment.findMany({ where: { companyId, entity: { in: entities }, entityId: { in: entityIds }, isActive: true }, orderBy: { createdAt: "desc" } }),
  ]);
  return {
    logs: logs.map((l): LogRow => ({ id: l.id, entityId: l.entityId, at: l.createdAt.toISOString(), who: l.userName ?? "System", action: l.action, label: l.label, diff: Object.fromEntries(Object.entries((l.diff ?? {}) as Record<string, [unknown, unknown]>).filter(([k]) => !isFieldHidden(perms, l.entity, k))) })),
    attachments: atts.map((a): AttachmentRow => ({ id: a.id, entityId: a.entityId, fileName: a.fileName, sizeBytes: a.sizeBytes, contentType: a.contentType, createdAt: a.createdAt.toISOString() })),
  };
}
