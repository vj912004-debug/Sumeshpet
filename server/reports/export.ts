import { workbookBuffer } from "../xlsx";
import { paramsLabel, type ReportDef, type ReportParams } from "./catalog";

/** Run a report and lay it out as one Excel sheet (money columns formatted, totals row). */
export async function reportWorkbook(companyId: string, def: ReportDef, p: Required<ReportParams>) {
  const r = await def.run(companyId, p);
  const money = r.columns.map((c, i) => (c.type === "money" ? i : -1)).filter((i) => i >= 0);
  const buf = await workbookBuffer([{ name: def.name, headers: r.columns.map((c) => c.label), rows: r.rows.map((row) => r.columns.map((c) => row[c.key] ?? null)), money, totals: money.length > 0 }]);
  const label = paramsLabel(def, p).replace(/\s+/g, "_");
  return { buf, fileName: `${def.name.replace(/\W+/g, "_")}_${label}.xlsx`, rows: r.rows.length };
}
