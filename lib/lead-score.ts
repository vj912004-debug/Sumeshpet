/**
 * Rule-based lead score 0–100 (cheap, explainable; AI scoring is Phase 5).
 * Source quality + estimated value + engagement + freshness.
 */
const SOURCE_POINTS: Record<string, number> = {
  REFERRAL: 30, WEBSITE: 22, PHONE: 22, EMAIL: 18, WALKIN: 25, INDIAMART: 15, TRADEINDIA: 12, DIAL4TRADE: 10, OTHER: 8,
};

export function leadScore(input: { source: string; estimatedValue: number; activities: number; daysSinceLastActivity: number | null; hasCustomer: boolean }): number {
  let s = SOURCE_POINTS[input.source] ?? 8;
  const v = input.estimatedValue;
  s += v >= 5_000_000 ? 30 : v >= 2_000_000 ? 24 : v >= 1_000_000 ? 18 : v >= 300_000 ? 10 : v > 0 ? 5 : 0;
  s += Math.min(20, input.activities * 5);
  if (input.daysSinceLastActivity !== null) s += input.daysSinceLastActivity <= 3 ? 10 : input.daysSinceLastActivity <= 14 ? 5 : -5;
  if (input.hasCustomer) s += 10;
  return Math.max(0, Math.min(100, s));
}

export const LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"] as const;
export const LEAD_STAGE_LABEL: Record<string, string> = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", QUOTED: "Quoted", WON: "Won", LOST: "Lost" };
export const LEAD_SOURCES = ["INDIAMART", "TRADEINDIA", "DIAL4TRADE", "WEBSITE", "PHONE", "EMAIL", "REFERRAL", "WALKIN", "OTHER"] as const;
export const LEAD_SOURCE_LABEL: Record<string, string> = { INDIAMART: "IndiaMART", TRADEINDIA: "TradeIndia", DIAL4TRADE: "Dial4Trade", WEBSITE: "Website", PHONE: "Phone", EMAIL: "Email", REFERRAL: "Referral", WALKIN: "Walk-in", OTHER: "Other" };
export const LOST_REASONS = ["Price too high", "Lost to competitor", "Project deferred", "Specification mismatch", "Delivery time", "No response", "Other"];
