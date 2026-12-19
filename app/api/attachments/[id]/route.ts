import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { getObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { moduleFor } from "@/server/entity-access";

async function load(id: string) {
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in again." }, { status: 401 }) };
  const a = await prisma.attachment.findFirst({ where: { id, companyId: user.companyId, isActive: true } });
  const mod = a && (await moduleFor(user.companyId, a.entity, a.entityId));
  if (!a || !mod) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  return { user, a, mod };
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await load((await params).id);
  if ("error" in r) return r.error;
  if (!can(r.user.permissions, r.mod, "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await getObject(r.a.storageKey);
  return new NextResponse(new Uint8Array(body), {
    headers: { "Content-Type": r.a.contentType, "Content-Disposition": `inline; filename="${encodeURIComponent(r.a.fileName)}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300" },
  });
}

/** Attachments are archived, not deleted. */
export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await load((await params).id);
  if ("error" in r) return r.error;
  if (!can(r.user.permissions, r.mod, "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await prisma.attachment.update({ where: { id: r.a.id }, data: { isActive: false, updatedById: r.user.id } });
  await writeAudit({ companyId: r.user.companyId, user: r.user, action: "detach", entity: r.a.entity, entityId: r.a.entityId, label: r.a.fileName });
  return NextResponse.json({ ok: true });
}
