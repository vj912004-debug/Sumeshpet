import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { formatDate } from "@/lib/format";
import { addrLine, pdfCompany, simplePdfResponse } from "@/server/pdf/respond";

export const runtime = "nodejs";
const CONDITION: Record<string, string> = { OK: "Good", DAMAGED: "Damaged", PARTS_MISSING: "Parts missing" };

/** Rental dispatch (RDC) or return (RRC) challan. Machines on hire are not a sale, so no values are shown. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "rent.contract", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const ch = await prisma.rentalChallan.findFirst({ where: { id, companyId: user.companyId }, include: { lines: true, contract: true } });
  if (!ch) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const c = ch.contract;
  const isReturn = ch.docType === "RRC";
  const checklist = Array.isArray(ch.checklist) ? (ch.checklist as { label: string; ok: boolean; note?: string }[]) : [];
  const res = await simplePdfResponse(req, {
    title: isReturn ? "Return challan" : "Delivery challan (on hire)", docNo: ch.docNo, docDate: ch.docDate.toISOString(), company: await pdfCompany(user.companyId), footerNote: c.customerName,
    blocks: [
      { kind: "parties", boxes: [
        { label: "Hirer", lines: [c.customerName, addrLine(c.billingAddress), c.billingGstin ? `GSTIN ${c.billingGstin}` : ""] },
        { label: isReturn ? "Returned from site" : "Deliver to site", lines: [c.customerName, addrLine(c.siteAddress), c.contactName ? `Contact: ${c.contactName}` : ""] },
      ] },
      { kind: "facts", items: [
        ["Rental agreement", c.docNo], ["Vehicle", ch.vehicleNo ?? ""], ["Transporter", ch.transporter ?? ""], ["LR no.", ch.lrNo ?? ""],
        ["Driver", [ch.driverName, ch.driverPhone].filter(Boolean).join(" · ")], ["Purpose", isReturn ? "Return of hired machine" : "Machine on hire — not for sale"], ["Prepared by", ch.createdByName ?? ""], ["Date", formatDate(ch.docDate)],
      ] },
      { kind: "table", title: "Machines", columns: [
        { label: "#", width: "5%" }, { label: "Machine", width: "40%" }, { label: "Hour meter", width: "13%", align: "right", mono: true }, { label: "Condition", width: "14%" }, { label: "Remarks", width: "28%" },
      ], rows: ch.lines.map((l, i) => [String(i + 1), l.machineLabel, l.hourMeter?.toString() ?? "—", CONDITION[l.condition] ?? l.condition, l.remarks ?? ""]) },
      ...(checklist.length ? [{ kind: "checklist" as const, title: isReturn ? "Return condition check" : "Pre-dispatch checklist", items: checklist }] : []),
      { kind: "text", title: "Notes", body: ch.notes ?? "" },
      { kind: "signatures", left: isReturn ? "Handed over by (hirer)" : "Received in good condition (hirer)", right: `For ${(await prisma.company.findUniqueOrThrow({ where: { id: user.companyId }, select: { legalName: true } })).legalName}` },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "RentalChallan", entityId: ch.id, label: ch.docNo });
  return res;
}
