import Decimal from "decimal.js";

/**
 * Machine configurator for oil filtration plants (pure).
 * Picks the base model that matches capacity × stages × mounting, adds the
 * chosen automation level and add-on options, and prices every line from the
 * customer's price list (falling back to the item's base sale price).
 */
export type ConfigItem = {
  id: string;
  code: string;
  name: string;
  type: string;
  capacityLph: number | null;
  stages: number | null;
  mounting: string | null;
  optionGroup: string | null;
  isConfigurable: boolean;
  salePrice: Decimal.Value;
  priceListRate?: Decimal.Value | null;
};

export type ConfigSelection = {
  capacityLph: number;
  stages: number;
  mounting: string;
  automationId?: string | null;
  addOnIds: string[];
};

export type ConfiguredLine = { itemId: string; code: string; name: string; qty: string; rate: string; role: "BASE" | "AUTOMATION" | "ADDON" };

export function configuratorChoices(items: ConfigItem[]) {
  const bases = items.filter((i) => i.isConfigurable && i.capacityLph);
  const uniq = <T,>(a: T[]) => [...new Set(a)].sort((x, y) => (x as number) - (y as number));
  return {
    capacities: uniq(bases.map((b) => b.capacityLph!)),
    stages: uniq(bases.map((b) => b.stages ?? 1)),
    mountings: [...new Set(bases.map((b) => b.mounting ?? "TROLLEY"))],
    automation: items.filter((i) => i.type === "OPTION" && i.optionGroup === "AUTOMATION"),
    addOns: items.filter((i) => i.type === "OPTION" && i.optionGroup === "ADDON"),
  };
}

const price = (i: ConfigItem) => new Decimal(i.priceListRate ?? i.salePrice).toFixed(2);

export function configure(items: ConfigItem[], sel: ConfigSelection): { lines: ConfiguredLine[]; total: string } | { error: string } {
  const base = items.find(
    (i) => i.isConfigurable && i.capacityLph === sel.capacityLph && (i.stages ?? 1) === sel.stages && (i.mounting ?? "TROLLEY") === sel.mounting,
  );
  if (!base) {
    const near = items.filter((i) => i.isConfigurable && i.capacityLph === sel.capacityLph).map((i) => `${i.stages === 2 ? "double" : "single"} stage ${(i.mounting ?? "").toLowerCase()}`);
    return { error: `No standard model for ${sel.capacityLph.toLocaleString("en-IN")} LPH ${sel.stages === 2 ? "double" : "single"} stage ${sel.mounting.toLowerCase()}.${near.length ? ` Available at this capacity: ${near.join(", ")}.` : ""}` };
  }
  const lines: ConfiguredLine[] = [{ itemId: base.id, code: base.code, name: base.name, qty: "1", rate: price(base), role: "BASE" }];
  if (sel.automationId) {
    const a = items.find((i) => i.id === sel.automationId && i.optionGroup === "AUTOMATION");
    if (!a) return { error: "Selected automation level is not available." };
    lines.push({ itemId: a.id, code: a.code, name: a.name, qty: "1", rate: price(a), role: "AUTOMATION" });
  }
  for (const id of sel.addOnIds) {
    const o = items.find((i) => i.id === id && i.optionGroup === "ADDON");
    if (o) lines.push({ itemId: o.id, code: o.code, name: o.name, qty: "1", rate: price(o), role: "ADDON" });
  }
  const total = lines.reduce((s, l) => s.add(l.rate), new Decimal(0)).toFixed(2);
  return { lines, total };
}
