import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { can } from "@/lib/permissions";
import { IMPORT_SPECS, type ImportType } from "@/lib/import-specs";

/** Downloadable Excel template with headers, one sample row and field notes. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  const type = new URL(req.url).searchParams.get("type") as ImportType;
  const spec = IMPORT_SPECS[type];
  if (!user || !spec || !can(user.permissions, spec.module, "create")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(spec.title);
  ws.columns = spec.fields.map((f) => ({ header: f.label + (f.required ? " *" : ""), key: f.key, width: Math.max(14, f.label.length + 4) }));
  ws.addRow(spec.sample);
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const notes = wb.addWorksheet("Notes");
  notes.columns = [{ header: "Column", width: 26 }, { header: "Notes", width: 80 }];
  notes.getRow(1).font = { bold: true };
  spec.fields.forEach((f) => notes.addRow([f.label + (f.required ? " (required)" : ""), f.hint ?? ""]));
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="sumesh-${type}-template.xlsx"` } });
}
