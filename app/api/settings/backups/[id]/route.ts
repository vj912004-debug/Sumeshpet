import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { prisma } from "@/server/db";
import { getObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import { OWNER_ROLE } from "@/lib/permissions";

export const runtime = "nodejs";

/** Download a database backup. Owner only: a backup holds every record, salaries included. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (user.roleKey !== OWNER_ROLE) return NextResponse.json({ error: "Only the owner can download backups." }, { status: 403 });
  const { id } = await params;
  const b = await prisma.backupRecord.findUnique({ where: { id } });
  if (!b || b.status !== "OK" || !b.storageKey || !b.fileName) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const buf = await getObject(b.storageKey).catch(() => null);
  if (!buf) return NextResponse.json({ error: "The backup file is missing from storage." }, { status: 404 });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "Backup", entityId: b.id, label: `Downloaded ${b.fileName}` });
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${b.fileName}"`, "Cache-Control": "no-store" } });
}
