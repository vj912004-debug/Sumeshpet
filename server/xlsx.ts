import ExcelJS from "exceljs";

export type Sheet = { name: string; headers: string[]; rows: (string | number | boolean | Date | null)[][]; money?: number[]; widths?: number[]; totals?: boolean };

/** Build an .xlsx with one sheet per entry: bold frozen header, ₹ number format on money columns, optional total row. */
export async function workbookBuffer(sheets: Sheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sumesh ERP";
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31).replace(/[\\/?*[\]:]/g, "-"));
    ws.addRow(s.headers).font = { bold: true };
    for (const r of s.rows) ws.addRow(r);
    if (s.totals && s.rows.length && s.money?.length) {
      const tr = s.headers.map((_, i) => (i === 0 ? "Total" : s.money!.includes(i) ? s.rows.reduce((a, r) => a + (typeof r[i] === "number" ? (r[i] as number) : 0), 0) : null));
      ws.addRow(tr).font = { bold: true };
    }
    ws.columns.forEach((c, i) => {
      c.width = s.widths?.[i] ?? Math.min(48, Math.max(10, s.headers[i]!.length + 3, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length + 2)));
      if (s.money?.includes(i)) c.numFmt = "#,##0.00";
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function xlsxResponse(buf: Buffer, fileName: string) {
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${fileName.replace(/[^\w.-]+/g, "_")}"`, "Cache-Control": "private, no-store" } });
}
