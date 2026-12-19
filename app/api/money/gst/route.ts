import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { gstReturns } from "@/server/queries/money";

export const runtime = "nodejs";

type Rate = { rate: string; taxable: string; igst: string; cgst: string; sgst: string };
const n = (s: string) => Number(s);
const ddmmyyyy = (s: string) => `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;

/** GSTR-1 / 3B data for a month as JSON (portal-style keys) or an Excel workbook (one sheet per section). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "money.gst", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  const period = url.searchParams.get("period") ?? "";
  if (!/^\d{4}-\d{2}$/.test(period)) return NextResponse.json({ error: "Period must be yyyy-mm." }, { status: 400 });
  const format = url.searchParams.get("format") === "json" ? "json" : "xlsx";
  const [r, company] = await Promise.all([gstReturns(user.companyId, period), prisma.company.findUniqueOrThrow({ where: { id: user.companyId }, select: { gstin: true } })]);
  const fp = `${period.slice(5, 7)}${period.slice(0, 4)}`;
  const g = r.gstr1;
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "GstReturn", entityId: period, label: `GST data ${r.label} (${format})` });

  if (format === "json") {
    const itms = (rates: Rate[]) => rates.map((x, i) => ({ num: i + 1, itm_det: { rt: n(x.rate), txval: n(x.taxable), iamt: n(x.igst), camt: n(x.cgst), samt: n(x.sgst), csamt: 0 } }));
    const byGstin = new Map<string, { ctin: string; inv: unknown[] }>();
    for (const b of g.b2b) { const e = byGstin.get(b.gstin) ?? { ctin: b.gstin, inv: [] }; e.inv.push({ inum: b.docNo, idt: ddmmyyyy(b.docDate), val: n(b.value), pos: b.pos, rchrg: b.reverseCharge ? "Y" : "N", inv_typ: "R", itms: itms(b.rates) }); byGstin.set(b.gstin, e); }
    const cdnrBy = new Map<string, { ctin: string; nt: unknown[] }>();
    for (const c of g.cdnr) { const e = cdnrBy.get(c.gstin) ?? { ctin: c.gstin, nt: [] }; e.nt.push({ ntty: "C", nt_num: c.noteNo, nt_dt: ddmmyyyy(c.noteDate), val: n(c.value), pos: c.pos, rchrg: "N", inv_typ: "R", itms: itms(c.rates) }); cdnrBy.set(c.gstin, e); }
    const json = {
      gstin: company.gstin, fp, version: "GST3.1.6", hash: "hash",
      b2b: [...byGstin.values()],
      b2cl: g.b2cl.map((b) => ({ pos: b.pos, inv: [{ inum: b.docNo, idt: ddmmyyyy(b.docDate), val: n(b.value), itms: itms(b.rates) }] })),
      b2cs: g.b2cs.map((b) => ({ sply_ty: b.supplyType, pos: b.pos, typ: "OE", rt: n(b.rate), txval: n(b.taxable), iamt: n(b.igst), camt: n(b.cgst), samt: n(b.sgst), csamt: 0 })),
      cdnr: [...cdnrBy.values()],
      cdnur: g.cdnur.map((c) => ({ typ: "B2CL", ntty: "C", nt_num: c.noteNo, nt_dt: ddmmyyyy(c.noteDate), val: n(c.value), pos: c.pos, itms: itms(c.rates) })),
      hsn: { data: g.hsn.map((h, i) => ({ num: i + 1, hsn_sc: h.hsn, desc: h.description, uqc: h.uqc, qty: n(h.qty), rt: n(h.rate), txval: n(h.taxable), iamt: n(h.igst), camt: n(h.cgst), samt: n(h.sgst), csamt: 0 })) },
      doc_issue: { doc_det: g.docSummary.map((d, i) => ({ doc_num: i + 1, docs: [{ num: 1, from: d.from ?? "", to: d.to ?? "", totnum: d.total, cancel: 0, net_issue: d.total }] })) },
    };
    return new NextResponse(JSON.stringify(json, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="GSTR1_${company.gstin}_${fp}.json"`, "Cache-Control": "private, no-store" } });
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "Sumesh ERP";
  const sheet = (name: string, headers: string[], rows: (string | number | null)[][], money: number[] = []) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(headers).font = { bold: true };
    for (const row of rows) ws.addRow(row.map((v, i) => (money.includes(i) && typeof v === "string" ? Number(v) : v)));
    ws.columns.forEach((c, i) => { c.width = Math.max(12, headers[i]!.length + 4); if (money.includes(i)) c.numFmt = "#,##0.00"; });
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };
  const b3 = r.gstr3b;
  sheet("GSTR-3B", ["Section", "Taxable", "IGST", "CGST", "SGST", "Total tax"], [
    ["3.1(a) Outward taxable supplies", b3.outward.taxable, b3.outward.igst, b3.outward.cgst, b3.outward.sgst, b3.outward.total],
    ["4(A)(5) ITC — all other", null, b3.itc.igst, b3.itc.cgst, b3.itc.sgst, b3.itc.total],
    ["Tax payable in cash", null, b3.cashPayable.igst, b3.cashPayable.cgst, b3.cashPayable.sgst, b3.cashPayable.total],
    ["Credit carried forward", null, b3.creditCarriedForward.igst, b3.creditCarriedForward.cgst, b3.creditCarriedForward.sgst, b3.creditCarriedForward.total],
  ], [1, 2, 3, 4, 5]);
  sheet("B2B", ["GSTIN", "Receiver", "Invoice no.", "Date", "Invoice value", "Place of supply", "Reverse charge", "Rate", "Taxable", "IGST", "CGST", "SGST"], g.b2b.flatMap((b) => b.rates.map((x) => [b.gstin, b.name, b.docNo, b.docDate, b.value, b.pos, b.reverseCharge ? "Y" : "N", Number(x.rate), x.taxable, x.igst, x.cgst, x.sgst])), [4, 8, 9, 10, 11]);
  sheet("B2CL", ["Invoice no.", "Date", "Invoice value", "Place of supply", "Rate", "Taxable", "IGST"], g.b2cl.flatMap((b) => b.rates.map((x) => [b.docNo, b.docDate, b.value, b.pos, Number(x.rate), x.taxable, x.igst])), [2, 5, 6]);
  sheet("B2CS", ["Type", "Place of supply", "Rate", "Taxable", "IGST", "CGST", "SGST"], g.b2cs.map((b) => [b.supplyType, b.pos, Number(b.rate), b.taxable, b.igst, b.cgst, b.sgst]), [3, 4, 5, 6]);
  sheet("CDNR", ["GSTIN", "Receiver", "Note no.", "Date", "Original invoice", "Original date", "Note value", "Rate", "Taxable", "IGST", "CGST", "SGST"], g.cdnr.flatMap((c) => c.rates.map((x) => [c.gstin, c.name, c.noteNo, c.noteDate, c.originalNo, c.originalDate, c.value, Number(x.rate), x.taxable, x.igst, x.cgst, x.sgst])), [6, 8, 9, 10, 11]);
  sheet("CDNUR", ["Note no.", "Date", "Note value", "Place of supply", "Rate", "Taxable", "IGST", "CGST", "SGST"], g.cdnur.flatMap((c) => c.rates.map((x) => [c.noteNo, c.noteDate, c.value, c.pos, Number(x.rate), x.taxable, x.igst, x.cgst, x.sgst])), [2, 5, 6, 7, 8]);
  sheet("HSN", ["HSN/SAC", "Description", "UQC", "Rate", "Quantity", "Taxable", "IGST", "CGST", "SGST"], g.hsn.map((h) => [h.hsn, h.description, h.uqc, Number(h.rate), Number(h.qty), h.taxable, h.igst, h.cgst, h.sgst]), [5, 6, 7, 8]);
  sheet("Docs", ["Nature of document", "From", "To", "Total"], g.docSummary.map((d) => [d.nature, d.from, d.to, d.total]));
  sheet("TDS deducted", ["Bill", "Vendor", "PAN", "Section", "Rate %", "Date", "Base", "TDS"], r.tds.deducted.map((t) => [t.docNo, t.vendorName, t.pan, t.section, Number(t.rate), t.date, t.base, t.tds]), [6, 7]);
  sheet("TDS by customers", ["Receipt", "Date", "Customer", "Amount", "TDS"], r.tds.receivedFromCustomers.map((t) => [t.docNo, t.date, t.customerName, t.amount, t.tds]), [3, 4]);
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buf as ArrayBuffer), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="GST_${fp}.xlsx"`, "Cache-Control": "private, no-store" } });
}
