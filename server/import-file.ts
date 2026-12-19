import "server-only";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";

export const MAX_IMPORT_ROWS = 5000;

/** Read the first sheet of an .xlsx or .csv into header + string rows. */
export async function readSheet(fileName: string, buf: Buffer): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const wb = new ExcelJS.Workbook();
  let ws: ExcelJS.Worksheet | undefined;
  if (/\.csv$/i.test(fileName)) ws = await wb.csv.read(Readable.from(buf));
  else {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    ws = wb.worksheets.find((w) => w.rowCount > 0);
  }
  if (!ws) return { headers: [], rows: [] };
  // Header = first row that has at least two non-empty cells
  let headerRow = 1;
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
    const filled = (ws.getRow(r).values as unknown[]).filter((v) => v !== null && v !== undefined && String(v).trim() !== "").length;
    if (filled >= 2) { headerRow = r; break; }
  }
  const hr = ws.getRow(headerRow);
  const headers: string[] = [];
  const cols: number[] = [];
  hr.eachCell({ includeEmpty: false }, (cell, col) => {
    const h = cell.text.trim();
    if (h && !headers.includes(h)) { headers.push(h); cols.push(col); }
  });
  const rows: Record<string, string>[] = [];
  for (let r = headerRow + 1; r <= ws.rowCount && rows.length < MAX_IMPORT_ROWS; r++) {
    const row = ws.getRow(r);
    const rec: Record<string, string> = {};
    let any = false;
    cols.forEach((c, i) => {
      const cell = row.getCell(c);
      let t = cell.text?.trim() ?? "";
      if (cell.value instanceof Date) t = cell.value.toISOString().slice(0, 10);
      if (t) any = true;
      rec[headers[i]!] = t;
    });
    if (any) rows.push(rec);
  }
  return { headers, rows };
}

/** Read the first sheet as raw rows of cell text (bank statements have free-form headers). */
export async function readRawRows(fileName: string, buf: Buffer, max = MAX_IMPORT_ROWS + 50): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  let ws: ExcelJS.Worksheet | undefined;
  if (/\.csv$/i.test(fileName)) ws = await wb.csv.read(Readable.from(buf));
  else {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    ws = wb.worksheets.find((w) => w.rowCount > 0);
  }
  if (!ws) return [];
  const out: string[][] = [];
  for (let r = 1; r <= ws.rowCount && out.length < max; r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= Math.max(row.cellCount, 1); c++) {
      const cell = row.getCell(c);
      cells.push(cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : (cell.text ?? "").trim());
    }
    out.push(cells);
  }
  return out;
}
