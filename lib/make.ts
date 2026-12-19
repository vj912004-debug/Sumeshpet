/** Manufacturing rules and labels (pure). */
export const WO_STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", RELEASED: "Released", IN_PROGRESS: "In production", COMPLETED: "Completed", CLOSED: "Closed", CANCELLED: "Cancelled" };
const WO_FLOW: Record<string, string[]> = {
  DRAFT: ["RELEASED", "CANCELLED"],
  RELEASED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: ["CLOSED"],
  CLOSED: [],
  CANCELLED: [],
};
export function woCanMove(from: string, to: string) {
  return WO_FLOW[from]?.includes(to) ?? false;
}
export function woAssertMove(from: string, to: string) {
  if (!woCanMove(from, to)) throw new Error(`A ${WO_STATUS_LABEL[from]?.toLowerCase() ?? from} work order cannot become ${WO_STATUS_LABEL[to]?.toLowerCase() ?? to}.`);
}
/** The order BOM is frozen once the work order is released. */
export const bomFrozen = (status: string) => status !== "DRAFT";

/** Default production stages for a filtration plant, with planned share of labour hours. */
export const PRODUCTION_STAGES: { stage: string; label: string; share: number; outsourcedByDefault?: boolean }[] = [
  { stage: "FABRICATION", label: "Fabrication (frame, vessels)", share: 25 },
  { stage: "MACHINING", label: "Machining & job work", share: 10, outsourcedByDefault: true },
  { stage: "PIPING", label: "Piping & vacuum circuit", share: 20 },
  { stage: "ELECTRICAL", label: "Electrical panel & wiring", share: 20 },
  { stage: "PAINTING", label: "Surface treatment & painting", share: 10, outsourcedByDefault: true },
  { stage: "TESTING", label: "Testing & final inspection", share: 15 },
];
export const STAGE_LABEL: Record<string, string> = Object.fromEntries(PRODUCTION_STAGES.map((s) => [s.stage, s.label]));
export const JOB_STATUS_LABEL: Record<string, string> = { PENDING: "Not started", IN_PROGRESS: "In progress", DONE: "Done", SKIPPED: "Skipped" };

export const QC_KIND_LABEL: Record<string, string> = { INCOMING: "Incoming", IN_PROCESS: "In-process", FINAL: "Final" };
export const QC_RESULT_LABEL: Record<string, string> = { PASS: "Pass", FAIL: "Fail", CONDITIONAL: "Accepted with deviation" };

/** Check templates per inspection kind. */
export const QC_TEMPLATES: Record<string, { param: string; spec: string }[]> = {
  INCOMING: [
    { param: "Visual / damage", spec: "No dents, rust or damage" },
    { param: "Dimensions", spec: "As per drawing / PO" },
    { param: "Make & model", spec: "As per PO" },
    { param: "Test certificate from vendor", spec: "Received" },
  ],
  IN_PROCESS: [
    { param: "Weld quality", spec: "No porosity, full penetration" },
    { param: "Hydro / leak test", spec: "No leak at 1.5× working pressure" },
    { param: "Workmanship", spec: "As per drawing" },
  ],
  FINAL: [
    { param: "Vacuum hold test", spec: "≤ 1 mbar rise in 30 min" },
    { param: "Heater insulation resistance", spec: "> 2 MΩ" },
    { param: "Panel interlocks & safety trips", spec: "All functional" },
    { param: "Paint & finish", spec: "Uniform, DFT ≥ 80 µm" },
  ],
};

/** Final test acceptance for a filtration plant (defaults; editable on the certificate). */
export const TC_LIMITS = { minBdvAfterKv: 60, maxMoistureAfterPpm: 10, maxVacuumMbar: 1, minFlowPct: 95 };

export function testCertResult(t: { capacityLph?: number | null; flowRateLph?: number | null; vacuumMbar?: number | null; bdvAfterKv?: number | null; moistureAfterPpm?: number | null; tests?: { ok: boolean }[] }): { result: "PASS" | "FAIL"; reasons: string[] } {
  const reasons: string[] = [];
  if (t.bdvAfterKv != null && t.bdvAfterKv < TC_LIMITS.minBdvAfterKv) reasons.push(`BDV after filtration ${t.bdvAfterKv} kV is below ${TC_LIMITS.minBdvAfterKv} kV.`);
  if (t.moistureAfterPpm != null && t.moistureAfterPpm > TC_LIMITS.maxMoistureAfterPpm) reasons.push(`Moisture after filtration ${t.moistureAfterPpm} ppm is above ${TC_LIMITS.maxMoistureAfterPpm} ppm.`);
  if (t.vacuumMbar != null && t.vacuumMbar > TC_LIMITS.maxVacuumMbar) reasons.push(`Vacuum ${t.vacuumMbar} mbar is above ${TC_LIMITS.maxVacuumMbar} mbar.`);
  if (t.capacityLph && t.flowRateLph != null && t.flowRateLph < (t.capacityLph * TC_LIMITS.minFlowPct) / 100) reasons.push(`Flow ${t.flowRateLph} LPH is below ${TC_LIMITS.minFlowPct}% of the rated ${t.capacityLph} LPH.`);
  if (t.tests?.some((x) => !x.ok)) reasons.push("One or more additional tests failed.");
  return { result: reasons.length ? "FAIL" : "PASS", reasons };
}

/** Serial numbers for the units of a work order: SPF-<yy><seq>-<n>. */
export function serialNumbers(prefix: string, woSeq: number, qty: number, year: number): string[] {
  return Array.from({ length: qty }, (_, i) => `${prefix}-${String(year).slice(2)}${String(woSeq).padStart(3, "0")}-${i + 1}`);
}
