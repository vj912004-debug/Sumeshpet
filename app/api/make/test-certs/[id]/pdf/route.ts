import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { simplePdfResponse } from "@/server/pdf/respond";
import { testCertPdfData } from "@/server/pdf/builders";

export const runtime = "nodejs";

/** Factory acceptance test certificate, one per machine serial number. Sent to the customer with the machine. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "make.qc", "view") && !can(user.permissions, "make.work-order", "view") && !can(user.permissions, "money.invoice", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const tc = await prisma.testCertificate.findFirst({ where: { id, companyId: user.companyId } });
  if (!tc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const res = await simplePdfResponse(req, await testCertPdfData(user.companyId, tc));
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "TestCertificate", entityId: tc.id, label: tc.docNo });
  return res;
}
