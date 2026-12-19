import { createHash } from "node:crypto";
import type { EInvoicePayload } from "@/lib/einvoice";

/**
 * E-invoice / e-way bill provider (GSP adapter). The sandbox provider is deterministic
 * and offline: the IRN is the SHA-256 of seller GSTIN + FY + doc type + number, exactly as the
 * IRP derives it, so re-sending the same invoice returns the same IRN. Wire a real GSP by
 * setting EINVOICE_PROVIDER=gsp with EINVOICE_GSP_URL / EINVOICE_GSP_KEY.
 */
export type IrnResult = { ok: true; irn: string; ackNo: string; ackDate: Date; signedQr: string } | { ok: false; error: string };
export type EwbResult = { ok: true; ewbNo: string; ewbDate: Date } | { ok: false; error: string };

export interface EInvoiceProvider {
  name: string;
  generateIrn(payload: EInvoicePayload, fy: string): Promise<IrnResult>;
  cancelIrn(irn: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }>;
  generateEwb(input: { irn: string; distanceKm: number; vehicleNo?: string | null; transporterGstin?: string | null }): Promise<EwbResult>;
  cancelEwb(ewbNo: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }>;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const digits = (hex: string, n: number) => BigInt(`0x${hex.slice(0, 15)}`).toString().padStart(n, "0").slice(-n);

export const sandboxProvider: EInvoiceProvider = {
  name: "sandbox",
  async generateIrn(p, fy) {
    if (p.BuyerDtls.Gstin === "URP") return { ok: false, error: "Unregistered buyer: e-invoice is not applicable." };
    const irn = sha(`${p.SellerDtls.Gstin}${fy}${p.DocDtls.Typ}${p.DocDtls.No}`);
    const ackNo = `1${digits(irn, 14)}`;
    const ackDate = new Date();
    // signed QR: a compact JWT-like token with the fields the IRP embeds in the QR
    const body = Buffer.from(JSON.stringify({ SellerGstin: p.SellerDtls.Gstin, BuyerGstin: p.BuyerDtls.Gstin, DocNo: p.DocDtls.No, DocTyp: p.DocDtls.Typ, DocDt: p.DocDtls.Dt, TotInvVal: p.ValDtls.TotInvVal, ItemCnt: p.ItemList.length, MainHsnCode: p.ItemList[0]?.HsnCd, Irn: irn, IrnDt: ackDate.toISOString() })).toString("base64url");
    const signedQr = `eyJhbGciOiJSUzI1NiJ9.${body}.${sha(body).slice(0, 43)}`;
    return { ok: true, irn, ackNo, ackDate, signedQr };
  },
  async cancelIrn() { return { ok: true }; },
  async generateEwb({ irn, distanceKm }) {
    if (!distanceKm || distanceKm < 1) return { ok: false, error: "Enter the distance in km for the e-way bill." };
    return { ok: true, ewbNo: `3${digits(sha(`ewb${irn}`), 11)}`, ewbDate: new Date() };
  },
  async cancelEwb() { return { ok: true }; },
};

/** HTTP GSP adapter: same contract, posts JSON to the configured provider. */
function gspProvider(url: string, key: string): EInvoiceProvider {
  const call = async <T,>(path: string, body: unknown): Promise<T> => {
    const res = await fetch(`${url.replace(/\/$/, "")}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const j = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(j.error ?? `GSP returned ${res.status}`);
    return j;
  };
  const wrap = async <T,>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> => { try { return await fn(); } catch (e) { return { ok: false, error: (e as Error).message }; } };
  return {
    name: "gsp",
    generateIrn: (payload, fy) => wrap(async () => { const r = await call<{ Irn: string; AckNo: string; AckDt: string; SignedQRCode: string }>("/einvoice/generate", { payload, fy }); return { ok: true as const, irn: r.Irn, ackNo: String(r.AckNo), ackDate: new Date(r.AckDt), signedQr: r.SignedQRCode }; }) as Promise<IrnResult>,
    cancelIrn: (irn, reason) => wrap(async () => { await call("/einvoice/cancel", { Irn: irn, CnlRsn: "2", CnlRem: reason }); return { ok: true as const }; }),
    generateEwb: (i) => wrap(async () => { const r = await call<{ EwbNo: string; EwbDt: string }>("/ewaybill/generate", i); return { ok: true as const, ewbNo: String(r.EwbNo), ewbDate: new Date(r.EwbDt) }; }) as Promise<EwbResult>,
    cancelEwb: (ewbNo, reason) => wrap(async () => { await call("/ewaybill/cancel", { ewbNo, reason }); return { ok: true as const }; }),
  };
}

export function einvoiceProvider(): EInvoiceProvider {
  if (process.env.EINVOICE_PROVIDER === "gsp" && process.env.EINVOICE_GSP_URL && process.env.EINVOICE_GSP_KEY) return gspProvider(process.env.EINVOICE_GSP_URL, process.env.EINVOICE_GSP_KEY);
  return sandboxProvider;
}
