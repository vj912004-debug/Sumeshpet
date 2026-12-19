import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { formatDate } from "@/lib/format";
import { TC_LIMITS } from "@/lib/make";
import { pdfCompany, simplePdfResponse } from "@/server/pdf/respond";

export const runtime = "nodejs";
const v = (x: { toString(): string } | null | undefined, unit: string) => (x == null ? "—" : `${x.toString()} ${unit}`);

/** Factory acceptance test certificate, one per machine serial number. Sent to the customer with the machine. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "make.qc", "view") && !can(user.permissions, "make.work-order", "view") && !can(user.permissions, "money.invoice", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const tc = await prisma.testCertificate.findFirst({ where: { id, companyId: user.companyId } });
  if (!tc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const company = await pdfCompany(user.companyId);
  const tests = (tc.tests as { name: string; spec: string; observed: string; ok: boolean }[] | null) ?? [];
  const ok = (cond: boolean | null) => (cond == null ? "—" : cond ? "OK" : "Not OK");
  const n = (x: { toString(): string } | null) => (x == null ? null : Number(x.toString()));
  const rows: string[][] = [
    ["Flow rate", tc.capacityLph ? `≥ ${Math.round((tc.capacityLph * TC_LIMITS.minFlowPct) / 100)} LPH` : "As rated", v(tc.flowRateLph, "LPH"), ok(tc.capacityLph && n(tc.flowRateLph) != null ? n(tc.flowRateLph)! >= (tc.capacityLph * TC_LIMITS.minFlowPct) / 100 : null)],
    ["Ultimate vacuum", `≤ ${TC_LIMITS.maxVacuumMbar} mbar`, v(tc.vacuumMbar, "mbar"), ok(n(tc.vacuumMbar) == null ? null : n(tc.vacuumMbar)! <= TC_LIMITS.maxVacuumMbar)],
    ["Heater load", "As rated", v(tc.heaterKw, "kW"), "—"],
    ["Oil outlet temperature", "60 ± 5 °C", v(tc.oilTempC, "°C"), "—"],
    ["BDV of oil — before", "—", v(tc.bdvBeforeKv, "kV"), "—"],
    ["BDV of oil — after", `≥ ${TC_LIMITS.minBdvAfterKv} kV`, v(tc.bdvAfterKv, "kV"), ok(n(tc.bdvAfterKv) == null ? null : n(tc.bdvAfterKv)! >= TC_LIMITS.minBdvAfterKv)],
    ["Moisture — before", "—", v(tc.moistureBeforePpm, "ppm"), "—"],
    ["Moisture — after", `≤ ${TC_LIMITS.maxMoistureAfterPpm} ppm`, v(tc.moistureAfterPpm, "ppm"), ok(n(tc.moistureAfterPpm) == null ? null : n(tc.moistureAfterPpm)! <= TC_LIMITS.maxMoistureAfterPpm)],
    ...tests.map((t) => [t.name, t.spec, t.observed, t.ok ? "OK" : "Not OK"]),
  ];
  const res = await simplePdfResponse(req, {
    title: "Test certificate", docNo: tc.docNo, docDate: tc.testDate.toISOString(), company,
    watermark: tc.status === "DRAFT" ? "DRAFT" : tc.status === "CANCELLED" ? "CANCELLED" : undefined, footerNote: tc.serialNo,
    blocks: [
      { kind: "facts", title: "Machine", items: [["Model", tc.modelName], ["Serial no.", tc.serialNo], ["Rated capacity", tc.capacityLph ? `${tc.capacityLph} LPH` : "—"], ["Test date", formatDate(tc.testDate)], ["Customer", tc.customerName ?? "—"], ["Sales order", tc.soNo ?? "—"], ["Tested by", tc.testedByName ?? ""], ["Witnessed by", tc.witnessedBy ?? "—"]] },
      { kind: "table", title: "Factory acceptance test (IS 335 oil, recirculation)", columns: [{ label: "Test", width: "34%" }, { label: "Acceptance", width: "24%" }, { label: "Observed", width: "24%", mono: true }, { label: "Result", width: "18%" }], rows },
      { kind: "text", title: "Result", body: tc.result === "PASS" ? "The machine meets the acceptance criteria above and is fit for dispatch." : tc.result === "FAIL" ? "The machine does NOT meet the acceptance criteria." : "Pending." },
      ...(tc.remarks ? [{ kind: "text" as const, title: "Remarks", body: tc.remarks }] : []),
      { kind: "signatures", left: tc.witnessedBy ? `Witnessed: ${tc.witnessedBy}` : "Quality engineer", right: `For ${company.legalName}` },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "TestCertificate", entityId: tc.id, label: tc.docNo });
  return res;
}
