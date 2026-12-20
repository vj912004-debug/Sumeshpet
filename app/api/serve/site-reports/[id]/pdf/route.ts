import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { getObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { simplePdfResponse } from "@/server/pdf/respond";
import { siteReportPdfData } from "@/server/pdf/builders";

export const runtime = "nodejs";


/** Service / site report with readings, photos and the customer's signature. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "serve.site-report", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const r = await prisma.siteReport.findFirst({ where: { id, companyId: user.companyId }, include: { visit: { include: { call: true } } } });
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const res = await simplePdfResponse(req, await siteReportPdfData(user.companyId, r));
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "SiteReport", entityId: r.id, label: r.docNo });
  return res;
}
