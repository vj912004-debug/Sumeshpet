"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma } from "../db";
import { requirePermission } from "../session";
import { writeAudit } from "../audit";
import { putObject } from "../storage";
import { runBackup } from "../services/backup";
import { BusinessError } from "../services/types";
import { DOC_GROUPS, normalisePrintSettings, printWarnings } from "@/lib/print-template";
import { OWNER_ROLE } from "@/lib/permissions";
import { run, type ActionResult } from "./_util";

// ── Print formats ────────────────────────────────────────

const printSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Give the format a name.").max(80),
  docGroup: z.enum(Object.keys(DOC_GROUPS) as [string, ...string[]]),
  isDefault: z.boolean(),
  settings: z.unknown(),
});

/** Save a print format. Exactly one default per document group. */
export async function savePrintTemplate(input: z.input<typeof printSchema>): Promise<ActionResult<{ id: string; warnings: string[] }>> {
  return run(async () => {
    const user = await requirePermission("settings.print", input.id ? "edit" : "create");
    const v = printSchema.parse(input);
    const settings = normalisePrintSettings(v.settings);
    const id = await prisma.$transaction(async (tx) => {
      const before = v.id ? await tx.printTemplate.findFirst({ where: { id: v.id, companyId: user.companyId } }) : null;
      if (v.id && !before) throw new BusinessError("Print format not found.");
      const count = await tx.printTemplate.count({ where: { companyId: user.companyId, docGroup: v.docGroup, isActive: true, ...(v.id ? { id: { not: v.id } } : {}) } });
      const isDefault = v.isDefault || count === 0;
      if (isDefault) await tx.printTemplate.updateMany({ where: { companyId: user.companyId, docGroup: v.docGroup, ...(v.id ? { id: { not: v.id } } : {}) }, data: { isDefault: false } });
      const data = { name: v.name, docGroup: v.docGroup, isDefault, settings, updatedById: user.id };
      const t = before ? await tx.printTemplate.update({ where: { id: before.id }, data }) : await tx.printTemplate.create({ data: { ...data, companyId: user.companyId, createdById: user.id } });
      await writeAudit({ companyId: user.companyId, user, action: before ? "update" : "create", entity: "PrintTemplate", entityId: t.id, label: `${t.name} (${DOC_GROUPS[t.docGroup]?.label})`, before: before ? { name: before.name, isDefault: before.isDefault, settings: before.settings } : undefined, after: { name: t.name, isDefault, settings } }, tx);
      return t.id;
    });
    revalidatePath("/settings/print");
    return { id, warnings: printWarnings(settings) };
  });
}

/** Retire a print format (kept for history). The group falls back to another format or the built-in look. */
export async function archivePrintTemplate(input: { id: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("settings.print", "edit");
    const t = await prisma.printTemplate.findFirst({ where: { id: input.id, companyId: user.companyId, isActive: true } });
    if (!t) throw new BusinessError("Print format not found.");
    await prisma.$transaction(async (tx) => {
      await tx.printTemplate.update({ where: { id: t.id }, data: { isActive: false, isDefault: false } });
      if (t.isDefault) {
        const next = await tx.printTemplate.findFirst({ where: { companyId: user.companyId, docGroup: t.docGroup, isActive: true }, orderBy: { updatedAt: "desc" } });
        if (next) await tx.printTemplate.update({ where: { id: next.id }, data: { isDefault: true } });
      }
      await writeAudit({ companyId: user.companyId, user, action: "delete", entity: "PrintTemplate", entityId: t.id, label: t.name }, tx);
    });
    revalidatePath("/settings/print");
  });
}

const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPG = [0xff, 0xd8, 0xff];

/** Upload a logo for print formats (PNG or JPEG, up to 1 MB). Returns its storage key. */
export async function uploadPrintLogo(form: FormData): Promise<ActionResult<{ key: string }>> {
  return run(async () => {
    const user = await requirePermission("settings.print", "edit");
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new BusinessError("Choose an image file.");
    if (file.size > 1024 * 1024) throw new BusinessError("The logo must be under 1 MB.");
    const buf = Buffer.from(await file.arrayBuffer());
    const isPng = PNG.every((b, i) => buf[i] === b);
    const isJpg = JPG.every((b, i) => buf[i] === b);
    if (!isPng && !isJpg) throw new BusinessError("Use a PNG or JPEG logo (SVG and WebP cannot be printed in PDFs).");
    const key = `print/${user.companyId}/logo-${randomUUID()}.${isPng ? "png" : "jpg"}`;
    await putObject(key, buf, isPng ? "image/png" : "image/jpeg");
    await writeAudit({ companyId: user.companyId, user, action: "attach", entity: "PrintTemplate", entityId: key, label: `Logo uploaded (${file.name})` });
    return { key };
  });
}

// ── Backups ──────────────────────────────────────────────

/** Back up the database now (owner only). Runs inline; typically a few seconds for this data size. */
export async function backupNow(): Promise<ActionResult<{ fileName: string; sizeBytes: number }>> {
  return run(async () => {
    const user = await requirePermission("settings.backup", "create");
    if (user.roleKey !== OWNER_ROLE) throw new BusinessError("Only the owner can take a backup.");
    let rec;
    try {
      rec = await runBackup("MANUAL", user.name);
    } catch (e) {
      throw new BusinessError(`Backup failed: ${(e as Error).message}`);
    }
    await writeAudit({ companyId: user.companyId, user, action: "create", entity: "Backup", entityId: rec.id, label: rec.fileName ?? "backup" });
    revalidatePath("/settings/backups");
    return { fileName: rec.fileName ?? "", sizeBytes: Number(rec.sizeBytes ?? 0) };
  });
}
