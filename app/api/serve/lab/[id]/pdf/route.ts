import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { simplePdfResponse } from "@/server/pdf/respond";
import { labReportPdfData } from "@/server/pdf/builders";

export const runtime = "nodejs";

/** Oil test report. Drafts carry a DRAFT watermark. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "serve.lab", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const l = await prisma.labReport.findFirst({ where: { id, companyId: user.companyId } });
  if (!l) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const res = await simplePdfResponse(req, await labReportPdfData(user.companyId, l));
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "LabReport", entityId: l.id, label: l.docNo });
  return res;
}
