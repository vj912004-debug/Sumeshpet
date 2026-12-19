"use server";
import { prisma } from "../db";
import { getCurrentUser } from "../session";
import { can } from "@/lib/permissions";

export type SearchHit = { id: string; kind: string; title: string; subtitle?: string; href: string };

/**
 * Global search for the command palette. Phase 0 indexes platform records;
 * each module registers its own searchable entities as it is built
 * (pg_trgm similarity on doc numbers, names, GSTIN, serials).
 */
export async function globalSearch(q: string): Promise<SearchHit[]> {
  const user = await getCurrentUser();
  if (!user) return [];
  const term = q.trim();
  if (term.length < 2) return [];
  const hits: SearchHit[] = [];
  const contains = { contains: term, mode: "insensitive" as const };

  if (can(user.permissions, "settings.users")) {
    const users = await prisma.user.findMany({
      where: { companyId: user.companyId, OR: [{ name: contains }, { email: contains }] },
      take: 5,
      include: { role: true },
    });
    hits.push(...users.map((u) => ({ id: u.id, kind: "User", title: u.name, subtitle: `${u.email} · ${u.role?.name ?? "No role"}`, href: `/settings/users?id=${u.id}` })));
  }
  if (can(user.permissions, "settings.company")) {
    const branches = await prisma.branch.findMany({
      where: { companyId: user.companyId, OR: [{ name: contains }, { code: contains }, { gstin: contains }, { city: contains }] },
      take: 5,
    });
    hits.push(...branches.map((b) => ({ id: b.id, kind: "Branch", title: b.name, subtitle: `${b.code} · ${b.city}`, href: `/settings/company` })));
  }
  if (can(user.permissions, "settings.audit")) {
    const logs = await prisma.auditLog.findMany({
      where: { companyId: user.companyId, OR: [{ label: contains }, { entity: contains }] },
      orderBy: { createdAt: "desc" },
      take: 5,
    });
    hits.push(...logs.map((l) => ({ id: l.id, kind: "Audit", title: `${l.entity} · ${l.label ?? l.entityId}`, subtitle: `${l.action} by ${l.userName ?? "System"}`, href: `/settings/audit?id=${l.id}` })));
  }
  return hits;
}
