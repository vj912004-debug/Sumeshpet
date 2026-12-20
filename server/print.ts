import { prisma } from "./db";
import { getObject } from "./storage";
import { DEFAULT_PRINT, normalisePrintSettings, type PrintSettings } from "@/lib/print-template";

export type ResolvedPrint = PrintSettings & { logo: Buffer | null };

/** The default print format of a document group, with the logo loaded. Falls back to the built-in look. */
export async function loadPrint(companyId: string, group: "SALES" | "PURCHASE" | "SIMPLE", templateId?: string | null): Promise<ResolvedPrint> {
  const t = templateId
    ? await prisma.printTemplate.findFirst({ where: { id: templateId, companyId } })
    : await prisma.printTemplate.findFirst({ where: { companyId, docGroup: group, isActive: true }, orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }] });
  const settings = t ? normalisePrintSettings(t.settings) : DEFAULT_PRINT;
  let logo: Buffer | null = null;
  if (settings.logoKey) logo = await getObject(settings.logoKey).catch(() => null);
  return { ...settings, logo };
}

/** Resolve unsaved settings (live preview in the print designer). */
export async function resolvePrint(raw: unknown): Promise<ResolvedPrint> {
  const settings = normalisePrintSettings(raw);
  const logo = settings.logoKey ? await getObject(settings.logoKey).catch(() => null) : null;
  return { ...settings, logo };
}
