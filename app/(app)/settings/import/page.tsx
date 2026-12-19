import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { can } from "@/lib/permissions";
import { IMPORT_SPECS, type ImportType } from "@/lib/import-specs";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = { title: "Import from Excel" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const me = await requirePagePermission("home", "view");
  const allowed = (Object.keys(IMPORT_SPECS) as ImportType[]).filter((t) => can(me.permissions, IMPORT_SPECS[t].module, "create"));
  const { type } = await searchParams;
  return <ImportWizard allowed={allowed} initialType={allowed.includes(type as ImportType) ? (type as ImportType) : allowed[0]} />;
}
