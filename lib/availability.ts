import { addDays, daysInclusive } from "./dates";

/**
 * Fleet availability (pure; business rule 4). A booking block is a date range a
 * machine is committed: a contract line, a maintenance job or a hold. Two active
 * blocks of the same machine may never overlap; maintenance blocks availability
 * exactly like a rental does.
 */
export type Block = { id: string; machineId: string; fromDate: string; toDate: string; kind: string; label: string; isActive?: boolean };

export const overlaps = (aFrom: string, aTo: string, bFrom: string, bTo: string) => aFrom <= bTo && bFrom <= aTo;

export function findClashes(blocks: Block[], machineId: string, from: string, to: string, ignoreIds: string[] = []): Block[] {
  return blocks
    .filter((b) => b.machineId === machineId && b.isActive !== false && !ignoreIds.includes(b.id) && overlaps(from, to, b.fromDate, b.toDate))
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
}

/** Earliest start on or after `from` when the machine is free for `days` consecutive days. */
export function nextFreeDate(blocks: Block[], machineId: string, from: string, days: number, ignoreIds: string[] = []): string {
  let start = from;
  for (let guard = 0; guard < 500; guard++) {
    const end = addDays(start, Math.max(1, days) - 1);
    const clash = findClashes(blocks, machineId, start, end, ignoreIds);
    if (!clash.length) return start;
    start = addDays(clash.reduce((m, b) => (b.toDate > m ? b.toDate : m), clash[0]!.toDate), 1);
  }
  return start;
}

/** Plain-language clash message for the UI and server errors. */
export function clashMessage(machineLabel: string, clash: Block[], blocks: Block[], machineId: string, from: string, to: string, ignoreIds: string[] = []): string {
  const first = clash[0]!;
  const free = nextFreeDate(blocks, machineId, from, daysInclusive(from, to), ignoreIds);
  const fmt = (s: string) => `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;
  return `${machineLabel} is already booked ${fmt(first.fromDate)} to ${fmt(first.toDate)} (${first.label}). Next free from ${fmt(free)} for the same length.`;
}

export type MachineState = "AVAILABLE" | "RESERVED" | "ON_RENT" | "IN_TRANSIT" | "MAINTENANCE" | "RETIRED";
export const MACHINE_STATE_LABEL: Record<MachineState, string> = {
  AVAILABLE: "Available", RESERVED: "Reserved", ON_RENT: "On rent", IN_TRANSIT: "In transit", MAINTENANCE: "Maintenance", RETIRED: "Retired",
};

/**
 * Status of a machine on a day, from its blocks and contract lines:
 * retired → maintenance in the yard → in transit (dispatched or returning today)
 * → on rent → reserved (a future booking within `reserveHorizonDays`) → available.
 */
export function machineStateOn(
  today: string,
  m: { isActive: boolean },
  blocks: Block[],
  lines: { status: string; dispatchedAt: string | null; returnedAt: string | null }[],
  reserveHorizonDays = 14,
): MachineState {
  if (!m.isActive) return "RETIRED";
  const active = blocks.filter((b) => b.isActive !== false);
  if (active.some((b) => b.kind === "MAINTENANCE" && overlaps(today, today, b.fromDate, b.toDate))) return "MAINTENANCE";
  if (lines.some((l) => (l.dispatchedAt === today && l.status === "DISPATCHED") || l.returnedAt === today)) return "IN_TRANSIT";
  if (lines.some((l) => l.status === "DISPATCHED")) return "ON_RENT";
  const horizon = addDays(today, reserveHorizonDays);
  if (active.some((b) => b.kind !== "MAINTENANCE" && overlaps(today, horizon, b.fromDate, b.toDate))) return "RESERVED";
  return "AVAILABLE";
}

/** Utilisation over [from, to]: share of days on rent (dispatched → returned). */
export function utilisation(lines: { dispatchedAt: string | null; returnedAt: string | null }[], from: string, to: string): { daysOnRent: number; totalDays: number; pct: number } {
  const total = daysInclusive(from, to);
  const covered = new Set<string>();
  for (const l of lines) {
    if (!l.dispatchedAt) continue;
    let d = l.dispatchedAt < from ? from : l.dispatchedAt;
    const end = !l.returnedAt || l.returnedAt > to ? to : l.returnedAt;
    for (let i = 0; d <= end && i < 2000; i++, d = addDays(d, 1)) covered.add(d);
  }
  return { daysOnRent: covered.size, totalDays: total, pct: total > 0 ? Math.round((covered.size / total) * 100) : 0 };
}
