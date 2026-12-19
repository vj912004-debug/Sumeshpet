import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { canAccessDoc } from "@/lib/doc-access";
import { formatDate, formatIndianNumber } from "@/lib/format";
import { addrLine, pdfCompany, simplePdfResponse } from "@/server/pdf/respond";

export const runtime = "nodejs";

type Pkg = { no?: number; description?: string; contents?: string; dimensions?: string | null; grossKg?: string | null; netKg?: string | null };

/** Packing list (?kind=packing, default) or delivery challan (?kind=challan) for a tax invoice. Quantities only, no values. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const d = await prisma.salesDoc.findFirst({ where: { id, companyId: user.companyId, docType: "TI" }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!d || !canAccessDoc(user.permissions, d.docType, d.kind)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const challan = new URL(req.url).searchParams.get("kind") === "challan";
  const company = await pdfCompany(user.companyId);
  const pk = (Array.isArray(d.packages) ? (d.packages as Pkg[]) : []).map((p, i) => ({ no: p.no ?? i + 1, description: p.description ?? p.contents ?? "", dimensions: p.dimensions ?? "", grossKg: p.grossKg ?? "", netKg: p.netKg ?? "" }));
  const kg = (k: "grossKg" | "netKg") => pk.reduce((s, p) => s + (Number(p[k]) || 0), 0);
  const qty = (v: { toString(): string }) => formatIndianNumber(v.toString(), Number(v.toString()) % 1 ? 3 : 0);
  const docNo = `${challan ? "DC" : "PL"}-${d.docNo}`;
  const res = await simplePdfResponse(req, {
    title: challan ? "Delivery challan" : "Packing list", docNo, docDate: (d.dispatchedAt ?? d.docDate).toISOString(), company,
    watermark: d.status === "DRAFT" || d.status === "PENDING_APPROVAL" ? "DRAFT" : d.status === "CANCELLED" ? "CANCELLED" : undefined,
    blocks: [
      { kind: "parties", boxes: [
        { label: "Consignee", lines: [d.customerName, addrLine(d.shippingAddress), d.billingGstin ? `GSTIN ${d.billingGstin}` : "", d.contactName ? `Kind attn: ${d.contactName}` : ""].filter(Boolean) },
        { label: "Transport", lines: [d.transporterName ?? "", d.transporterGstin ? `Transporter ID ${d.transporterGstin}` : "", d.vehicleNo ? `Vehicle ${d.vehicleNo}` : "", d.lrNo ? `LR ${d.lrNo}${d.lrDate ? ` dt ${formatDate(d.lrDate)}` : ""}` : "", d.ewbNo && d.ewbStatus === "GENERATED" ? `E-way bill ${d.ewbNo}` : ""].filter(Boolean) },
      ] },
      { kind: "facts", items: [["Invoice", d.docNo], ["Invoice date", formatDate(d.docDate)], ...(d.customerPoNo ? [["Customer PO", d.customerPoNo]] as [string, string][] : []), ["Packages", String(pk.length || "—")], ...(pk.length ? [["Gross / net weight", `${formatIndianNumber(kg("grossKg"), 1)} / ${formatIndianNumber(kg("netKg"), 1)} kg`]] as [string, string][] : [])] },
      { kind: "table", title: "Goods", columns: [{ label: "#", width: "6%" }, { label: "Description", width: "60%" }, { label: "HSN", width: "14%", mono: true }, { label: "Qty", width: "20%", align: "right", mono: true }],
        rows: d.lines.map((l) => [String(l.lineNo), l.description, l.hsnSac, `${qty(l.qty)} ${l.uomCode}`]) },
      ...(!challan ? [{ kind: "table" as const, title: "Packages", columns: [{ label: "Pkg", width: "8%" }, { label: "Contents", width: "44%" }, { label: "Dimensions", width: "20%" }, { label: "Gross kg", width: "14%", align: "right" as const, mono: true }, { label: "Net kg", width: "14%", align: "right" as const, mono: true }],
        rows: pk.map((p) => [String(p.no), p.description, p.dimensions, p.grossKg, p.netKg]), empty: "No packages entered." }] : []),
      ...(challan ? [{ kind: "text" as const, title: "Declaration", body: "Received the above goods in good order and condition. Shortages or damage, if any, are noted below." }] : []),
      { kind: "signatures", left: challan ? "Receiver's signature and seal" : "Packed by", right: `For ${company.legalName}` },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "SalesDoc", entityId: d.id, label: docNo });
  return res;
}
