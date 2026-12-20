import type { Metadata } from "next";
import { requireUser } from "@/server/session";
import { prisma } from "@/server/db";
import { DEFAULT_PREFS, type NotifyPrefs } from "@/lib/messaging";
import { NotificationsView } from "./notifications-view";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const [rows, me] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { notifyPrefs: true, email: true, phone: true } }),
  ]);
  return (
    <NotificationsView
      rows={rows.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, kind: n.kind, at: n.createdAt.toISOString(), dueAt: n.dueAt?.toISOString() ?? null, read: !!n.readAt }))}
      prefs={{ ...DEFAULT_PREFS, ...((me.notifyPrefs ?? {}) as NotifyPrefs) }}
      email={me.email}
      phone={me.phone}
    />
  );
}
