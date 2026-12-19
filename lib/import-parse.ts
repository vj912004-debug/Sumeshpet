import { GST_STATES } from "./gstin";
import { CUSTOMER_TYPE_LABEL, ITEM_TYPE_LABEL } from "./schemas/masters";

/** Loose → canonical conversions for imported cells. */
export const cleanMoney = (v: string | undefined) => {
  const s = (v ?? "").replace(/[₹,\s]/g, "").replace(/^Rs\.?/i, "");
  if (!s) return "0";
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2).replace(/\.00$/, "") : s;
};

export function stateCodeFrom(v: string | undefined): string {
  const s = (v ?? "").trim();
  if (!s) return "";
  if (/^\d{1,2}$/.test(s)) return s.padStart(2, "0");
  const hit = Object.entries(GST_STATES).find(([, name]) => name.toLowerCase() === s.toLowerCase());
  return hit?.[0] ?? "";
}

function byLabel(map: Record<string, string>, v: string | undefined, fallback: string) {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return fallback;
  const hit = Object.entries(map).find(([k, label]) => k.toLowerCase() === s || label.toLowerCase() === s || label.toLowerCase().startsWith(s));
  return hit?.[0] ?? fallback;
}
export const customerTypeFrom = (v: string | undefined) => byLabel(CUSTOMER_TYPE_LABEL, v, "INDUSTRIAL");
export const itemTypeFrom = (v: string | undefined) => byLabel({ ...ITEM_TYPE_LABEL, FINISHED: "Finished" }, v, "SPARE");
export const mountingFrom = (v: string | undefined) => {
  const s = (v ?? "").trim().toLowerCase();
  return s.startsWith("tro") ? "TROLLEY" : s.startsWith("sk") ? "SKID" : s.startsWith("veh") ? "VEHICLE" : "";
};
