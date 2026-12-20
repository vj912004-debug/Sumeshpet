import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { prisma } from "@/server/db";
import { writeAudit } from "@/server/audit";
import { can, isFieldHidden } from "@/lib/permissions";
import { simplePdfResponse } from "@/server/pdf/respond";
import { payslipPdfData } from "@/server/pdf/builders";

export const runtime = "nodejs";

/** Payslip PDF: payroll staff who may see salaries, or the employee themself once the run is approved. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id, lineId } = await params;
  const line = await prisma.payrollLine.findFirst({ where: { id: lineId, runId: id, run: { companyId: user.companyId } }, select: { employee: { select: { userId: true } }, run: { select: { status: true } }, empName: true } });
  if (!line) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const staff = can(user.permissions, "people.payroll", "view") && !isFieldHidden(user.permissions, "Employee", "salary");
  const self = line.employee.userId === user.id && ["APPROVED", "POSTED"].includes(line.run.status);
  if (!staff && !self) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const data = await payslipPdfData(user.companyId, id, lineId);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "PayrollRun", entityId: id, label: `Payslip ${line.empName}` });
  return simplePdfResponse(req, data);
}
