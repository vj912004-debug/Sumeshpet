import "server-only";
import { prisma } from "../db";
import { loadSalesDocForPdf, renderSalesDocPdf } from "./sales-doc-render";
import { labReportPdfData, siteReportPdfData, testCertPdfData } from "./builders";
import { simplePdfBuffer } from "./respond";

export type PdfKind = "doc" | "tc" | "lab" | "site";
export const PDF_KINDS: PdfKind[] = ["doc", "tc", "lab", "site"];
const ENTITY: Record<PdfKind, string> = { doc: "SalesDoc", tc: "TestCertificate", lab: "LabReport", site: "SiteReport" };
export const pdfEntity = (k: PdfKind) => ENTITY[k];

/**
 * Render any customer-facing PDF by kind. Caller is responsible for access checks
 * (staff permission, portal ownership or a signed share token).
 */
export async function renderAnyPdf(companyId: string | null, kind: PdfKind, id: string): Promise<{ buf: Buffer; docNo: string; fileName: string; companyId: string } | null> {
  const file = (n: string) => `${n.replace(/[^\w.-]+/g, "_")}.pdf`;
  if (kind === "doc") {
    const cid = companyId ?? (await prisma.salesDoc.findUnique({ where: { id }, select: { companyId: true } }))?.companyId;
    if (!cid) return null;
    const d = await loadSalesDocForPdf(cid, id);
    if (!d) return null;
    return { ...(await renderSalesDocPdf(cid, d)), companyId: cid };
  }
  if (kind === "lab") {
    const l = await prisma.labReport.findFirst({ where: { id, ...(companyId ? { companyId } : {}) } });
    if (!l) return null;
    const data = await labReportPdfData(l.companyId, l);
    return { buf: await simplePdfBuffer(data), docNo: data.docNo, fileName: file(data.docNo), companyId: l.companyId };
  }
  if (kind === "tc") {
    const tc = await prisma.testCertificate.findFirst({ where: { id, ...(companyId ? { companyId } : {}) } });
    if (!tc) return null;
    const data = await testCertPdfData(tc.companyId, tc);
    return { buf: await simplePdfBuffer(data), docNo: data.docNo, fileName: file(data.docNo), companyId: tc.companyId };
  }
  const r = await prisma.siteReport.findFirst({ where: { id, ...(companyId ? { companyId } : {}) }, include: { visit: { include: { call: true } } } });
  if (!r) return null;
  const data = await siteReportPdfData(r.companyId, r);
  return { buf: await simplePdfBuffer(data), docNo: data.docNo, fileName: file(data.docNo), companyId: r.companyId };
}

export function pdfResponse(req: Request, r: { buf: Buffer; fileName: string }, cache = "private, no-store") {
  const download = new URL(req.url).searchParams.has("download");
  return new Response(new Uint8Array(r.buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${r.fileName}"`, "Cache-Control": cache, "X-Robots-Tag": "noindex" } });
}
