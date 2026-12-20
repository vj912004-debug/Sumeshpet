import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { normalisePrintSettings } from "@/lib/print-template";
import { loadExtras } from "@/server/queries/record";
import { PrintDesigner } from "./print-designer";

export const metadata: Metadata = { title: "Print formats" };

export default async function PrintSettingsPage() {
  const me = await requirePagePermission("settings.print", "view");
  const rows = await prisma.printTemplate.findMany({ where: { companyId: me.companyId, isActive: true }, orderBy: [{ docGroup: "asc" }, { isDefault: "desc" }, { name: "asc" }] });
  const extras = await loadExtras(me.companyId, "PrintTemplate", rows.map((r) => r.id));
  return (
    <PrintDesigner
      canEdit={can(me.permissions, "settings.print", "edit")}
      canCreate={can(me.permissions, "settings.print", "create")}
      templates={rows.map((r) => ({ id: r.id, name: r.name, docGroup: r.docGroup, isDefault: r.isDefault, updatedAt: r.updatedAt.toISOString(), settings: normalisePrintSettings(r.settings) }))}
      logs={extras.logs}
    />
  );
}
