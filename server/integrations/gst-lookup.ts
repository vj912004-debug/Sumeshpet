import { validateGstin } from "@/lib/gstin";

/**
 * GSTIN lookup adapter. Wire a GST verification API provider (GSP / public
 * search API) by setting GST_LOOKUP_URL + GST_LOOKUP_KEY. Until then the
 * lookup validates offline and derives state + PAN from the number itself.
 */
export type GstinLookup = {
  ok: boolean;
  source: "provider" | "offline";
  error?: string;
  legalName?: string;
  tradeName?: string;
  stateCode?: string;
  state?: string;
  pan?: string;
  address?: { line1?: string; city?: string; pincode?: string };
};

export async function lookupGstin(gstin: string): Promise<GstinLookup> {
  const g = validateGstin(gstin);
  if (!g.valid) return { ok: false, source: "offline", error: g.error };
  const url = process.env.GST_LOOKUP_URL;
  const key = process.env.GST_LOOKUP_KEY;
  if (url && key) {
    try {
      const res = await fetch(`${url.replace(/\/$/, "")}/${encodeURIComponent(gstin.toUpperCase())}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const j = (await res.json()) as { legalName?: string; tradeName?: string; address?: GstinLookup["address"] };
        return { ok: true, source: "provider", legalName: j.legalName, tradeName: j.tradeName, address: j.address, stateCode: g.stateCode, state: g.stateName, pan: g.pan };
      }
    } catch {
      // fall through to offline
    }
  }
  return { ok: true, source: "offline", stateCode: g.stateCode, state: g.stateName, pan: g.pan };
}
