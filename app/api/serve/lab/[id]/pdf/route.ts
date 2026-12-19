import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { formatDate } from "@/lib/format";
import { VERDICT_LABEL, limitText, type Verdict } from "@/lib/oil";
import { pdfCompany, simplePdfResponse } from "@/server/pdf/respond";
import type { LabResult } from "@/server/queries/serve";

export const runtime = "nodejs";

/** Oil test report. Drafts carry a DRAFT watermark. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "serve.lab", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const l = await prisma.labReport.findFirst({ where: { id, companyId: user.companyId } });
  if (!l) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const eq = l.equipmentId ? await prisma.customerEquipment.findUnique({ where: { id: l.equipmentId }, include: { siteAddress: true } }) : null;
  const results = l.results as LabResult[];
  const res = await simplePdfResponse(req, {
    title: "Oil test report", docNo: l.docNo, docDate: l.docDate.toISOString(), company: await pdfCompany(user.companyId), footerNote: l.customerName,
    watermark: l.status === "DRAFT" ? "Draft" : l.status === "CANCELLED" ? "Cancelled" : undefined,
    blocks: [
      { kind: "parties", boxes: [
        { label: "Customer", lines: [l.customerName, eq?.siteAddress ? [eq.siteAddress.city, eq.siteAddress.state].filter(Boolean).join(", ") : ""] },
        { label: "Equipment", lines: eq ? [eq.name, [eq.make, eq.serialNo && `Sr. ${eq.serialNo}`, eq.ratingKva && `${eq.ratingKva} kVA`, eq.voltageClass].filter(Boolean).join(" · "), eq.oilQtyLtr ? `Oil quantity ${eq.oilQtyLtr} L` : ""] : ["Not specified"] },
      ] },
      { kind: "facts", items: [["Sample no.", l.sampleNo], ["Sampling point", l.samplePoint ?? ""], ["Sampled on", formatDate(l.sampledAt)], ["Received on", formatDate(l.receivedAt)], ["Sampled by", l.sampledBy ?? ""], ["Tested by", l.testedByName ?? ""], ["Overall", VERDICT_LABEL[l.verdict as Verdict] ?? l.verdict], ["Status", l.status === "ISSUED" ? "Issued" : l.status === "DRAFT" ? "Draft" : "Cancelled"]] },
      { kind: "table", title: "Test results", columns: [{ label: "Test", width: "38%" }, { label: "Result", width: "18%", align: "right", mono: true }, { label: "Unit", width: "10%" }, { label: "Limit", width: "18%" }, { label: "Verdict", width: "16%" }],
        rows: results.map((r) => [r.name, r.value, r.unit, limitText(r), VERDICT_LABEL[r.verdict as Verdict] ?? r.verdict]) },
      { kind: "text", title: "Remarks and recommendation", body: l.remarks ?? "" },
      { kind: "text", body: "Results relate only to the sample tested. Limits as configured for in-service transformer oil." },
      { kind: "signatures", left: `Tested by: ${l.testedByName ?? ""}`, right: "Authorised signatory" },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "LabReport", entityId: l.id, label: l.docNo });
  return res;
}
