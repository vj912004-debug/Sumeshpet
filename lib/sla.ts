/** Service SLA (pure). Hours per priority live in BUSINESS_CONFIG; an AMC can tighten response time. */
export type Priority = "LOW" | "NORMAL" | "HIGH" | "CRITICAL";
export const PRIORITY_LABEL: Record<Priority, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", CRITICAL: "Critical" };

export type SlaHours = Record<Priority, { response: number; resolution: number }>;

export function slaDue(hours: SlaHours, priority: string, reportedAt: Date, responseOverride?: number | null) {
  const h = hours[(priority as Priority) in hours ? (priority as Priority) : "NORMAL"];
  const response = responseOverride && responseOverride > 0 ? Math.min(responseOverride, h.response) : h.response;
  return {
    responseDueAt: new Date(reportedAt.getTime() + response * 3600000),
    resolutionDueAt: new Date(reportedAt.getTime() + h.resolution * 3600000),
  };
}

export type SlaState = "MET" | "MISSED" | "ON_TRACK" | "AT_RISK" | "BREACHED";
export const SLA_LABEL: Record<SlaState, string> = { MET: "Met", MISSED: "Missed", ON_TRACK: "On track", AT_RISK: "At risk", BREACHED: "Breached" };

/** At risk = less than a quarter of the window left. */
export function slaState(startedAt: Date, dueAt: Date, doneAt: Date | null, now = new Date()): SlaState {
  if (doneAt) return doneAt <= dueAt ? "MET" : "MISSED";
  if (now > dueAt) return "BREACHED";
  const left = dueAt.getTime() - now.getTime();
  const window = dueAt.getTime() - startedAt.getTime();
  return left < window * 0.25 ? "AT_RISK" : "ON_TRACK";
}

export function durationText(ms: number): string {
  const neg = ms < 0;
  const m = Math.round(Math.abs(ms) / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  const s = d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
  return neg ? `${s} ago` : s;
}
