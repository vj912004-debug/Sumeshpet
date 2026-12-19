import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { formatDate, formatIndianNumber } from "@/lib/format";
import { STOCK_DOC_LABEL } from "@/lib/stock";
import { pdfCompany, simplePdfResponse } from "@/server/pdf/respond";

export const runtime = "nodejs";

/** Gate pass / material slip for the security gate and the shop floor. No values. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "buy.stock", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const d = await prisma.stockDoc.findFirst({ where: { id, companyId: user.companyId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!d) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const locs = await prisma.location.findMany({ where: { id: { in: [d.fromLocationId, d.toLocationId].filter((x): x is string => !!x) } } });
  const ln = (x: string | null) => locs.find((l) => l.id === x)?.name ?? "";
  const company = await pdfCompany(user.companyId);
  const gp = d.docType === "GATEPASS";
  const res = await simplePdfResponse(req, {
    title: gp ? (d.returnable ? "Returnable gate pass" : "Non-returnable gate pass") : (STOCK_DOC_LABEL[d.docType] ?? d.docType), docNo: d.docNo, docDate: d.docDate.toISOString(), company,
    watermark: d.status === "DRAFT" ? "DRAFT" : d.status === "CANCELLED" ? "CANCELLED" : undefined,
    blocks: [
      { kind: "facts", items: [
        ["Date", formatDate(d.docDate)], ...(gp ? [["Party", d.partyName ?? ""], ["Purpose", d.purpose ?? ""], ["Vehicle", d.vehicleNo ?? ""], ["Return by", d.returnable && d.expectedReturn ? formatDate(d.expectedReturn) : d.returnable ? "—" : "Not returnable"]] as [string, string][] : [["From", ln(d.fromLocationId)], ["To", ln(d.toLocationId)], ["Reason", d.reason ?? ""]] as [string, string][]),
      ] },
      { kind: "table", title: "Items", columns: [{ label: "#", width: "6%" }, { label: "Item", width: "54%" }, { label: "Qty", width: "18%", align: "right", mono: true }, { label: "Serial / note", width: "22%" }],
        rows: d.lines.map((l, i) => [String(i + 1), l.description, `${formatIndianNumber(l.qty.toString(), Number(l.qty) % 1 ? 3 : 0)} ${l.uomCode}`, [l.serialNo, l.note].filter(Boolean).join(" · ")]) },
      { kind: "signatures", left: gp ? "Security (out)" : "Received by", right: `For ${company.legalName}` },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "StockDoc", entityId: d.id, label: d.docNo });
  return res;
}
