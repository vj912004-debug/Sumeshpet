import { overlaps } from "./availability";

/** Technician suggestion (pure): skill match, free on the dates, same city, lighter load. */
export const SKILLS = ["FILTRATION", "DRY_OUT", "OIL_TEST", "REPAIR", "COMMISSIONING", "ELECTRICAL"] as const;
export const SKILL_LABEL: Record<string, string> = { FILTRATION: "Oil filtration", DRY_OUT: "Dry-out", OIL_TEST: "Oil testing", REPAIR: "Machine repair", COMMISSIONING: "Commissioning", ELECTRICAL: "Electrical" };

/** Skill a call kind needs. */
export const KIND_SKILL: Record<string, string> = {
  BREAKDOWN: "REPAIR", FILTRATION: "FILTRATION", DRY_OUT: "DRY_OUT", OIL_TEST: "OIL_TEST", REPAIR: "REPAIR",
  COMMISSIONING: "COMMISSIONING", AMC_VISIT: "FILTRATION", INSPECTION: "OIL_TEST",
};

export type TechInput = { id: string; name: string; skills: string[]; baseCity: string };
export type Busy = { technicianId: string; from: string; to: string; label: string };
export type Suggestion = { id: string; name: string; score: number; available: boolean; reasons: string[]; clash?: string };

export function suggestTechnicians(techs: TechInput[], busy: Busy[], need: { kind: string; city?: string | null; from: string; to: string }): Suggestion[] {
  const skill = KIND_SKILL[need.kind];
  return techs
    .map((t) => {
      const reasons: string[] = [];
      let score = 0;
      const mine = busy.filter((b) => b.technicianId === t.id);
      const clash = mine.find((b) => overlaps(need.from, need.to, b.from, b.to));
      const available = !clash;
      if (available) { score += 4; reasons.push("Free on these dates"); }
      if (skill && t.skills.includes(skill)) { score += 3; reasons.push(SKILL_LABEL[skill]!); }
      if (need.city && t.baseCity.toLowerCase() === need.city.toLowerCase()) { score += 2; reasons.push(`Based in ${t.baseCity}`); }
      const load = mine.filter((b) => b.to >= need.from).length;
      if (load === 0) { score += 1; reasons.push("No other upcoming jobs"); }
      return { id: t.id, name: t.name, score, available, reasons, clash: clash?.label };
    })
    .sort((a, b) => Number(b.available) - Number(a.available) || b.score - a.score || a.name.localeCompare(b.name));
}
