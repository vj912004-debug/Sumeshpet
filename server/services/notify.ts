import type { Tx } from "./types";
import { fanOutNotification } from "./messaging";

type Note = { title: string; body?: string; href: string; kind?: string; entity?: string; entityId?: string; dueAt?: Date };

/** Notify every active user of a role (owners always see it too). */
export async function notifyRole(tx: Tx, companyId: string, roleKeys: string | string[], n: Note) {
  const keys = [...new Set([...(Array.isArray(roleKeys) ? roleKeys : [roleKeys]), "owner"])];
  const users = await tx.user.findMany({ where: { companyId, isActive: true, role: { key: { in: keys } } }, select: { id: true } });
  if (!users.length) return;
  await tx.notification.createMany({ data: users.map((u) => ({ companyId, userId: u.id, kind: n.kind ?? "attention", title: n.title, body: n.body, href: n.href, entity: n.entity, entityId: n.entityId, dueAt: n.dueAt ?? new Date() })) });
  await fanOutNotification(tx, companyId, users.map((u) => u.id), { kind: n.kind ?? "attention", title: n.title, body: n.body, href: n.href });
}

export async function notifyUser(tx: Tx, companyId: string, userId: string | null | undefined, n: Note) {
  if (!userId) return;
  await tx.notification.create({ data: { companyId, userId, kind: n.kind ?? "info", title: n.title, body: n.body, href: n.href, entity: n.entity, entityId: n.entityId, dueAt: n.dueAt ?? new Date() } });
  await fanOutNotification(tx, companyId, [userId], { kind: n.kind ?? "info", title: n.title, body: n.body, href: n.href });
}

/** Mark open notifications about a record as read (the task is done). */
export async function clearNotifications(tx: Tx, entityId: string) {
  await tx.notification.updateMany({ where: { entityId, readAt: null }, data: { readAt: new Date() } });
}
