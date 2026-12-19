import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { RolesView } from "./roles-view";

export const metadata: Metadata = { title: "Roles & permissions" };

export default async function RolesPage() {
  const me = await requirePagePermission("settings.roles", "view");
  const roles = await prisma.role.findMany({
    where: { companyId: me.companyId },
    include: { permissions: true, hiddenFields: true, _count: { select: { users: true } } },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
  });
  return (
    <RolesView
      canEdit={can(me.permissions, "settings.roles", "edit")}
      roles={roles.map((r) => ({
        id: r.id, key: r.key, name: r.name, description: r.description ?? "", users: r._count.users,
        grants: r.permissions.map((p) => `${p.module}:${p.action}`),
        hidden: r.hiddenFields.map((h) => `${h.entity}.${h.field}`),
      }))}
    />
  );
}
