import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can, isFieldHidden } from "@/lib/permissions";
import { bankTransferRows } from "@/server/queries/people";
import { periodLabel } from "@/lib/people";
import { workbookBuffer, xlsxResponse } from "@/server/xlsx";

export const runtime = "nodejs";

/** Salary bank-transfer sheet plus PF and ESI registers for an approved payroll run. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "people.payroll", "export") || isFieldHidden(user.permissions, "Employee", "salary")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const data = await bankTransferRows(user.companyId, id);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!["APPROVED", "POSTED"].includes(data.run.status)) return NextResponse.json({ error: "Approve the payroll run before exporting the bank file." }, { status: 409 });
  const missing = data.rows.filter((r) => !r.account || !r.ifsc).map((r) => `${r.code} ${r.name}`);
  const buf = await workbookBuffer([
    { name: "Bank transfer", headers: ["Emp code", "Beneficiary name", "Bank", "Account no.", "IFSC", "Amount", "Narration"], rows: data.rows.filter((r) => r.net > 0 && r.account && r.ifsc).map((r) => [r.code, r.name, r.bankName, r.account, r.ifsc, r.net, `Salary ${periodLabel(data.run.period)}`]), money: [5], totals: true },
    { name: "PF register", headers: ["UAN", "Emp code", "Name", "Gross", "EPF wages", "EPS wages", "EE share (12%)", "EPS (8.33%)", "ER EPF share", "NCP days"], rows: data.rows.filter((r) => r.pfEmployee > 0).map((r) => { const w = Math.min(r.basic, 15000); return [r.uan, r.code, r.name, r.gross, w, w, r.pfEmployee, r.epsEmployer, r.pfEmployer - r.epsEmployer, 0]; }), money: [3, 4, 5, 6, 7, 8], totals: true },
    { name: "ESI register", headers: ["ESIC no.", "Emp code", "Name", "Paid days", "Gross", "EE (0.75%)", "ER (3.25%)"], rows: data.rows.filter((r) => r.esiEmployee > 0 || r.esiEmployer > 0).map((r) => [r.esic, r.code, r.name, r.paidDays, r.gross, r.esiEmployee, r.esiEmployer]), money: [4, 5, 6], totals: true },
    ...(missing.length ? [{ name: "Check before upload", headers: ["Employees without bank account or IFSC (not in the transfer sheet)"], rows: missing.map((m) => [m]) }] : []),
  ]);
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "PayrollRun", entityId: id, label: `${data.run.docNo} bank file` });
  return xlsxResponse(buf, `Salary_${data.run.period}.xlsx`);
}
