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

/** Dates as they come out of Indian exports: dd-mm-yyyy, dd/mm/yy, d-Mon-yyyy, yyyy-mm-dd, or an Excel serial. */
export function parseLooseDate(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000); return d.toISOString().slice(0, 10); }
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ](\d{2,4})$/);
  if (m) { const mi = mon.indexOf(m[2]!.toLowerCase()); if (mi < 0) return null; return fmt(m[3]!, mi + 1, Number(m[1])); }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return fmt(m[3]!, Number(m[2]), Number(m[1]));
  return null;
}
function fmt(y: string, mo: number, d: number): string | null {
  const yy = y.length === 2 ? 2000 + Number(y) : Number(y);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(yy, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null;
  return dt.toISOString().slice(0, 10);
}

/** Signed amount from "1,23,456.00" plus an optional Dr/Cr column or suffix; `positive` is the side that counts as +. */
export function signedAmount(v: string | undefined, drCr: string | undefined, positive: "Dr" | "Cr"): number | null {
  let s = (v ?? "").replace(/[₹,\s]/g, "").replace(/^Rs\.?/i, "");
  let side = (drCr ?? "").trim().toLowerCase();
  const suffix = s.match(/(dr|cr)\.?$/i);
  if (suffix) { side = suffix[1]!.toLowerCase(); s = s.slice(0, suffix.index); }
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  if (!s || !/^\d+(\.\d+)?$/.test(s)) return null;
  let n = Number(s) * (neg ? -1 : 1);
  if (side.startsWith(positive === "Dr" ? "c" : "d")) n = -n;
  return Math.round(n * 100) / 100;
}

export const departmentFrom = (v: string | undefined) => {
  const s = (v ?? "").trim().toUpperCase();
  const keys = ["PRODUCTION", "SERVICE", "RENTAL", "STORES", "PURCHASE", "SALES", "ACCOUNTS", "ADMIN"];
  return keys.find((k) => k === s || k.startsWith(s.slice(0, 4)) && s.length >= 3) ?? "ADMIN";
};
