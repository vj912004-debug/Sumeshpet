import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { putObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { moduleFor } from "@/server/entity-access";

const MAX = 15 * 1024 * 1024;
const ALLOWED = /^(application\/pdf|image\/(png|jpeg|webp|gif)|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document)|application\/vnd\.ms-excel|application\/msword|text\/csv|text\/plain)$/;

/** Upload an attachment to any record the user can edit. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const form = await req.formData();
  const entity = String(form.get("entity") ?? "");
  const entityId = String(form.get("entityId") ?? "");
  const file = form.get("file");
  const mod = entityId ? await moduleFor(user.companyId, entity, entityId) : null;
  if (!mod || !entityId || !(file instanceof File)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (!can(user.permissions, mod, "edit") && !can(user.permissions, mod, "create")) return NextResponse.json({ error: "You cannot attach files here." }, { status: 403 });
  if (file.size > MAX) return NextResponse.json({ error: "Files can be up to 15 MB." }, { status: 413 });
  if (!ALLOWED.test(file.type)) return NextResponse.json({ error: "Upload a PDF, image, Word, Excel or CSV file." }, { status: 415 });
  const key = `${user.companyId}/${entity}/${entityId}/${randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
  await putObject(key, Buffer.from(await file.arrayBuffer()), file.type);
  const a = await prisma.attachment.create({ data: { companyId: user.companyId, entity, entityId, fileName: file.name, contentType: file.type, sizeBytes: file.size, storageKey: key, createdById: user.id } });
  await writeAudit({ companyId: user.companyId, user, action: "attach", entity, entityId, label: file.name });
  return NextResponse.json({ id: a.id, fileName: a.fileName, sizeBytes: a.sizeBytes, createdAt: a.createdAt.toISOString() });
}
