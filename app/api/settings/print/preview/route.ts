import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { resolvePrint } from "@/server/print";
import { loadSalesDocForPdf, renderSalesDocPdf } from "@/server/pdf/sales-doc-render";
import { pdfCompany, simplePdfBuffer } from "@/server/pdf/respond";
import type { SimplePdfData } from "@/server/pdf/simple-pdf";

export const runtime = "nodejs";

/** Live preview for the print designer: renders a real recent document (or a sample) with unsaved settings. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "settings.print", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { docGroup?: string; settings?: unknown; draft?: boolean } | null;
  if (!body) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const print = await resolvePrint(body.settings);
  let buf: Buffer;
  if (body.docGroup === "SALES") {
    const latest = await prisma.salesDoc.findFirst({ where: { companyId: user.companyId, docType: { in: ["TI", "QTN"] }, status: { not: "CANCELLED" } }, orderBy: [{ docType: "desc" }, { createdAt: "desc" }], select: { id: true } });
    const d = latest ? await loadSalesDocForPdf(user.companyId, latest.id) : null;
    if (!d) return NextResponse.json({ error: "Create a quotation or invoice first to preview sales documents." }, { status: 404 });
    if (body.draft) d.status = "DRAFT";
    buf = (await renderSalesDocPdf(user.companyId, d, { print })).buf;
  } else {
    const company = { ...(await pdfCompany(user.companyId)), print };
    const purchase = body.docGroup === "PURCHASE";
    const sample: SimplePdfData = {
      title: purchase ? "Purchase order (sample)" : "Delivery challan (sample)", docNo: purchase ? "PO-SAMPLE" : "DC-SAMPLE", docDate: new Date().toISOString(), company,
      watermark: body.draft && print.watermarkDrafts ? "DRAFT" : undefined,
      blocks: [
        { kind: "parties", boxes: [{ label: purchase ? "Vendor" : "Consignee", lines: ["Demo Industries Pvt Ltd", "Plot 12, GIDC Makarpura", "Vadodara, Gujarat 390010", "GSTIN 24AAACD0000A1Z5"] }, { label: "Reference", lines: [purchase ? "Indent IND-0012" : "Sales order SO-0028", "Delivery: within 2 weeks"] }] },
        { kind: "table", columns: [{ label: "#", width: "6%" }, { label: "Description", width: "54%" }, { label: "HSN", width: "14%", mono: true }, { label: "Qty", width: "12%", align: "right" }, { label: "UoM", width: "14%" }], rows: [["1", "Vacuum pump 300 m³/h", "84141000", "1", "Nos"], ["2", "Filter cartridge 5 micron", "84212300", "12", "Nos"], ["3", "SS flexible hose 2 in", "73069000", "4", "Mtr"]] },
        { kind: "text", title: "Notes", body: "This is a sample to preview the letterhead, colours and footer." },
        { kind: "signatures", left: "Received by", right: print.signatureLabel },
      ],
    };
    buf = await simplePdfBuffer(sample);
  }
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
}
