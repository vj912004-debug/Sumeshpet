import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { getObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";
import { CALL_KIND_LABEL, COVERAGE_LABEL } from "@/lib/rent-serve";
import { VERDICT_LABEL, type Verdict } from "@/lib/oil";
import { loadOilParams } from "@/server/services/oil";
import { pdfCompany, simplePdfResponse } from "@/server/pdf/respond";
import type { PdfColumn } from "@/server/pdf/simple-pdf";

export const runtime = "nodejs";
const STAGE: Record<string, string> = { BEFORE: "Before", AFTER: "After", ROUTINE: "Routine", LAB: "Lab" };

async function image(storageKey: string, contentType: string): Promise<Buffer | null> {
  if (!["image/jpeg", "image/png"].includes(contentType)) return null;
  try { return Buffer.from(await getObject(storageKey)); } catch { return null; }
}

/** Service / site report with readings, photos and the customer's signature. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "serve.site-report", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const r = await prisma.siteReport.findFirst({ where: { id, companyId: user.companyId }, include: { visit: { include: { call: true } } } });
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const call = r.visit.call;
  const [readings, oilParams, atts, techs] = await Promise.all([
    prisma.oilReading.findMany({ where: { siteReportId: r.id }, include: { equipment: { select: { name: true } } }, orderBy: { takenAt: "asc" } }),
    loadOilParams(prisma, user.companyId),
    prisma.attachment.findMany({ where: { companyId: user.companyId, entity: "SiteReport", entityId: r.id, isActive: true }, orderBy: { createdAt: "asc" } }),
    prisma.technician.findMany({ where: { id: { in: [r.visit.leadTechnicianId, ...r.visit.technicianIds] } }, select: { id: true, name: true } }),
  ]);
  const codes = oilParams.filter((p) => readings.some((x) => (x.values as Record<string, unknown>)[p.code] != null && (x.values as Record<string, unknown>)[p.code] !== ""));
  const width = codes.length ? `${Math.floor(52 / codes.length)}%` : "10%";
  const columns: PdfColumn[] = [{ label: "Equipment", width: "26%" }, { label: "Stage", width: "10%" }, ...codes.map((p) => ({ label: `${p.code} (${p.unit})`, width, align: "right" as const, mono: true })), { label: "Verdict", width: "12%" }];
  const photos = (await Promise.all(atts.filter((a) => a.id !== r.signatureAttachmentId).slice(0, 6).map((a) => image(a.storageKey, a.contentType)))).filter((x): x is Buffer => x !== null);
  const sigAtt = atts.find((a) => a.id === r.signatureAttachmentId);
  const signature = sigAtt ? await image(sigAtt.storageKey, sigAtt.contentType) : null;
  const checklist = (Array.isArray(r.checklist) ? r.checklist : []) as { label: string; done: boolean }[];
  const tname = new Map(techs.map((x) => [x.id, x.name]));
  const res = await simplePdfResponse(req, {
    title: "Service report", docNo: r.docNo, docDate: r.completedAt.toISOString(), company: await pdfCompany(user.companyId), footerNote: call.customerName,
    blocks: [
      { kind: "parties", boxes: [
        { label: "Customer", lines: [call.customerName, [call.siteLabel, call.siteCity].filter(Boolean).join(" · "), call.contactName ? `Contact: ${call.contactName}` : ""] },
        { label: "Job", lines: [`${CALL_KIND_LABEL[call.kind]} · ${COVERAGE_LABEL[call.coverage]}`, `Call ${call.docNo} · Job card ${r.visit.docNo}`, `Crew: ${[r.visit.leadTechnicianId, ...r.visit.technicianIds].map((x) => tname.get(x)).filter(Boolean).join(", ")}`] },
      ] },
      { kind: "facts", items: [["Arrived", formatDateTime(r.arrivedAt)], ["Completed", formatDateTime(r.completedAt)], ["Hours worked", `${r.hoursWorked.toString()} h`], ["Oil processed", r.oilProcessedLtr ? `${r.oilProcessedLtr} L` : "—"]] },
      { kind: "text", title: "Problem reported", body: call.description },
      { kind: "text", title: "Work done", body: r.workDone },
      ...(readings.length ? [{ kind: "table" as const, title: "Oil test readings", columns, rows: readings.map((x) => { const v = x.values as Record<string, unknown>; return [x.equipment.name, STAGE[x.stage] ?? x.stage, ...codes.map((p) => (v[p.code] == null || v[p.code] === "" ? "—" : String(v[p.code]))), VERDICT_LABEL[x.verdict as Verdict] ?? x.verdict]; }) }] : []),
      ...(checklist.length ? [{ kind: "checklist" as const, title: "Site checklist", items: checklist.map((c) => ({ label: c.label, ok: c.done })) }] : []),
      { kind: "images", title: "Photos", srcs: photos },
      { kind: "text", title: "Customer remarks", body: r.customerRemarks ?? "" },
      { kind: "signatures", left: `Technician: ${tname.get(r.visit.leadTechnicianId) ?? r.submittedByName ?? ""}`, right: `Customer: ${r.signedByName ?? ""}`, rightImage: signature },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "SiteReport", entityId: r.id, label: r.docNo });
  return res;
}
