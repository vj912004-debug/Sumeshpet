import { prisma } from "../db";
import { can, isFieldHidden, type PermissionSet } from "@/lib/permissions";
import type { ReportDef } from "./catalog";

/** A report needs the report library, the module it reads and (if any) its sensitive field. */
export function canRunReport(p: PermissionSet | null | undefined, def: ReportDef): boolean {
  if (!can(p, "insights.reports", "view") || !can(p, def.module, "view")) return false;
  return !(def.sensitive && isFieldHidden(p, def.sensitive.entity, def.sensitive.field));
}

/** Permissions of a user outside a request (scheduled reports run as the person who set them up). */
export async function permissionsOf(userId: string): Promise<PermissionSet | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, include: { role: { include: { permissions: true, hiddenFields: true } } } });
  if (!u || !u.isActive || u.customerId || !u.role) return null;
  return { roleKey: u.role.key, grants: new Set(u.role.permissions.map((x) => `${x.module}:${x.action}`)), hidden: new Set(u.role.hiddenFields.map((h) => `${h.entity}.${h.field}`)) };
}
