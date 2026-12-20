/** Data builders for operational PDFs, shared by staff routes, the customer portal and share links. */
import type { LabResult } from "@/server/queries/serve";
import type { Prisma } from "@prisma/client";
import type { PdfColumn, SimplePdfData } from "./simple-pdf";
import { CALL_KIND_LABEL, COVERAGE_LABEL } from "@/lib/rent-serve";
import { TC_LIMITS } from "@/lib/make";
import { VERDICT_LABEL, limitText, type Verdict } from "@/lib/oil";
import { formatDate, formatDateTime } from "@/lib/format";
import { getObject } from "@/server/storage";
import { loadOilParams } from "@/server/services/oil";
import { pdfCompany } from "./respond";
import { prisma } from "@/server/db";

type SiteReportWithVisit = Prisma.SiteReportGetPayload<{ include: { visit: { include: { call: true } } } }>;

export async function labReportPdfData(companyId: string, l: Awaited<ReturnType<typeof prisma.labReport.findFirstOrThrow>>): Promise<SimplePdfData> {
  const eq = l.equipmentId ? await prisma.customerEquipment.findUnique({ where: { id: l.equipmentId }, include: { siteAddress: true } }) : null;
  const results = l.results as LabResult[];
  return {
    title: "Oil test report", docNo: l.docNo, docDate: l.docDate.toISOString(), company: await pdfCompany(companyId), footerNote: l.customerName,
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
  };
}

const v = (x: { toString(): string } | null | undefined, unit: string) => (x == null ? "—" : `${x.toString()} ${unit}`);

/** Factory acceptance test certificate, one per machine serial number. Sent to the customer with the machine. */

export async function testCertPdfData(companyId: string, tc: Awaited<ReturnType<typeof prisma.testCertificate.findFirstOrThrow>>): Promise<SimplePdfData> {
  const company = await pdfCompany(companyId);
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
  return {
    title: "Test certificate", docNo: tc.docNo, docDate: tc.testDate.toISOString(), company,
    watermark: tc.status === "DRAFT" ? "DRAFT" : tc.status === "CANCELLED" ? "CANCELLED" : undefined, footerNote: tc.serialNo,
    blocks: [
      { kind: "facts", title: "Machine", items: [["Model", tc.modelName], ["Serial no.", tc.serialNo], ["Rated capacity", tc.capacityLph ? `${tc.capacityLph} LPH` : "—"], ["Test date", formatDate(tc.testDate)], ["Customer", tc.customerName ?? "—"], ["Sales order", tc.soNo ?? "—"], ["Tested by", tc.testedByName ?? ""], ["Witnessed by", tc.witnessedBy ?? "—"]] },
      { kind: "table", title: "Factory acceptance test (IS 335 oil, recirculation)", columns: [{ label: "Test", width: "34%" }, { label: "Acceptance", width: "24%" }, { label: "Observed", width: "24%", mono: true }, { label: "Result", width: "18%" }], rows },
      { kind: "text", title: "Result", body: tc.result === "PASS" ? "The machine meets the acceptance criteria above and is fit for dispatch." : tc.result === "FAIL" ? "The machine does NOT meet the acceptance criteria." : "Pending." },
      ...(tc.remarks ? [{ kind: "text" as const, title: "Remarks", body: tc.remarks }] : []),
      { kind: "signatures", left: tc.witnessedBy ? `Witnessed: ${tc.witnessedBy}` : "Quality engineer", right: `For ${company.legalName}` },
    ],
  };
}

const STAGE: Record<string, string> = { BEFORE: "Before", AFTER: "After", ROUTINE: "Routine", LAB: "Lab" };

async function image(storageKey: string, contentType: string): Promise<Buffer | null> {
  if (!["image/jpeg", "image/png"].includes(contentType)) return null;
  try { return Buffer.from(await getObject(storageKey)); } catch { return null; }
}

/** Service / site report with readings, photos and the customer's signature. */

export async function siteReportPdfData(companyId: string, r: SiteReportWithVisit): Promise<SimplePdfData> {
  const call = r.visit.call;
  const [readings, oilParams, atts, techs] = await Promise.all([
    prisma.oilReading.findMany({ where: { siteReportId: r.id }, include: { equipment: { select: { name: true } } }, orderBy: { takenAt: "asc" } }),
    loadOilParams(prisma, companyId),
    prisma.attachment.findMany({ where: { companyId: companyId, entity: "SiteReport", entityId: r.id, isActive: true }, orderBy: { createdAt: "asc" } }),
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
  return {
    title: "Service report", docNo: r.docNo, docDate: r.completedAt.toISOString(), company: await pdfCompany(companyId), footerNote: call.customerName,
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
  };
}

/** Payslip for one employee in a payroll run. Amounts in ₹ with two decimals. */
export async function payslipPdfData(companyId: string, runId: string, lineId: string): Promise<SimplePdfData | null> {
  const line = await prisma.payrollLine.findFirst({ where: { id: lineId, runId, run: { companyId } }, include: { run: true, employee: true } });
  if (!line) return null;
  const company = await pdfCompany(companyId);
  const { periodLabel } = await import("@/lib/people");
  const { formatIndianNumber } = await import("@/lib/format");
  const m = (x: { toString(): string }) => formatIndianNumber(x.toString());
  const e = line.employee;
  const earnings: [string, { toString(): string }][] = [["Basic", line.basic], ["HRA", line.hra], ["Conveyance", line.conveyance], ["Special allowance", line.specialAllowance], ["Site allowance", line.siteAllowance], ["Overtime", line.otPay]];
  const deductions: [string, { toString(): string }][] = [["Provident fund (12%)", line.pfEmployee], ["ESI (0.75%)", line.esiEmployee], ["Professional tax", line.pt], ["Income tax (TDS)", line.tds], ["Other deductions", line.otherDeduction]];
  const rows = Array.from({ length: Math.max(earnings.length, deductions.length) }, (_, i) => [earnings[i]?.[0] ?? "", earnings[i] ? m(earnings[i]![1]) : "", deductions[i]?.[0] ?? "", deductions[i] ? m(deductions[i]![1]) : ""]);
  rows.push(["Gross earnings", m(line.gross), "Total deductions", m(line.totalDeductions)]);
  return {
    title: "Payslip", docNo: `${line.run.docNo}-${line.empCode}`, docDate: new Date(`${line.run.period}-01T00:00:00Z`).toISOString(), company,
    watermark: line.run.status === "DRAFT" ? "DRAFT" : line.run.status === "CANCELLED" ? "CANCELLED" : undefined,
    footerNote: `Payslip ${periodLabel(line.run.period)} · ${line.empCode}`,
    blocks: [
      { kind: "facts", title: `Salary for ${periodLabel(line.run.period)}`, items: [["Employee", `${line.empName} (${line.empCode})`], ["Designation", e.designation], ["Department", line.department], ["Date of joining", formatDate(e.joinDate)], ["PAN", e.pan ?? "—"], ["UAN", e.uan ?? "—"], ["ESIC no.", e.esicNo ?? "—"], ["Bank account", e.bankAccount ? `${e.bankName ?? ""} ····${e.bankAccount.slice(-4)}` : "—"]] },
      { kind: "facts", title: "Attendance", items: [["Days in month", String(line.daysInMonth)], ["Paid days", line.paidDays.toString()], ["Loss of pay days", line.lopDays.toString()], ["Site days", String(line.siteDays)], ["Overtime hours", line.otHours.toString()]] },
      { kind: "table", columns: [{ label: "Earnings", width: "30%" }, { label: "₹", width: "20%", align: "right", mono: true }, { label: "Deductions", width: "30%" }, { label: "₹", width: "20%", align: "right", mono: true }], rows },
      { kind: "facts", title: "Net pay", items: [["Net salary payable", `₹ ${m(line.net)}`], ["Employer PF + EPS", `₹ ${m(line.pfEmployer)}`], ["Employer ESI", `₹ ${m(line.esiEmployer)}`]] },
      ...(line.note ? [{ kind: "text" as const, title: "Note", body: line.note }] : []),
      { kind: "text", title: "", body: "This is a computer-generated payslip and does not need a signature." },
    ],
  };
}
