/**
 * Print formats (letterheads). Settings are stored as JSON on PrintTemplate and
 * always pass through `normalisePrintSettings`, so a bad value can never break a PDF.
 */

export const DOC_GROUPS: Record<string, { label: string; examples: string }> = {
  SALES: { label: "Sales documents", examples: "Quotation, proforma, sales order, tax invoice, credit note" },
  PURCHASE: { label: "Purchase documents", examples: "Indent, RFQ, purchase order, GRN" },
  SIMPLE: { label: "Operational documents", examples: "Challans, packing list, test certificate, site and lab reports, gate pass, payslip" },
};

export type PrintSettings = {
  layout: "classic" | "centered";
  paper: "A4" | "LETTER";
  accent: string;
  ink: string;
  tableHeaderFill: string;
  fontSize: number;
  margin: number;
  /** storage key of an uploaded logo (Attachment), resolved to an image at render time */
  logoKey: string | null;
  logoWidth: number;
  showMark: boolean;
  companyNameSize: number;
  tagline: string;
  headerLines: string[];
  showContactLine: boolean;
  showTaxIds: boolean;
  showBankDetails: boolean;
  showSignature: boolean;
  signatureLabel: string;
  footerText: string;
  showPageNumbers: boolean;
  watermarkDrafts: boolean;
};

export const DEFAULT_PRINT: PrintSettings = {
  layout: "classic", paper: "A4", accent: "#D9822B", ink: "#0E1726", tableHeaderFill: "#EEF1F5",
  fontSize: 8.5, margin: 34, logoKey: null, logoWidth: 90, showMark: true, companyNameSize: 13,
  tagline: "", headerLines: [], showContactLine: true, showTaxIds: true, showBankDetails: true, showSignature: true,
  signatureLabel: "Authorised signatory", footerText: "", showPageNumbers: true, watermarkDrafts: true,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v: unknown, max: number, d = "") => (typeof v === "string" ? v.slice(0, max) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const hex = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v.toUpperCase() : d);

export function normalisePrintSettings(raw: unknown): PrintSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_PRINT;
  return {
    layout: r.layout === "centered" ? "centered" : "classic",
    paper: r.paper === "LETTER" ? "LETTER" : "A4",
    accent: hex(r.accent, d.accent),
    ink: hex(r.ink, d.ink),
    tableHeaderFill: hex(r.tableHeaderFill, d.tableHeaderFill),
    fontSize: clamp(r.fontSize, 7, 11, d.fontSize),
    margin: clamp(r.margin, 18, 60, d.margin),
    logoKey: typeof r.logoKey === "string" && r.logoKey ? r.logoKey.slice(0, 300) : null,
    logoWidth: clamp(r.logoWidth, 30, 200, d.logoWidth),
    showMark: bool(r.showMark, d.showMark),
    companyNameSize: clamp(r.companyNameSize, 9, 22, d.companyNameSize),
    tagline: str(r.tagline, 120),
    headerLines: Array.isArray(r.headerLines) ? r.headerLines.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 4).map((x) => x.slice(0, 140)) : [],
    showContactLine: bool(r.showContactLine, d.showContactLine),
    showTaxIds: bool(r.showTaxIds, d.showTaxIds),
    showBankDetails: bool(r.showBankDetails, d.showBankDetails),
    showSignature: bool(r.showSignature, d.showSignature),
    signatureLabel: str(r.signatureLabel, 60, d.signatureLabel) || d.signatureLabel,
    footerText: str(r.footerText, 200),
    showPageNumbers: bool(r.showPageNumbers, d.showPageNumbers),
    watermarkDrafts: bool(r.watermarkDrafts, d.watermarkDrafts),
  };
}

/** WCAG contrast ratio between two hex colours (used to warn about unreadable accents). */
export function contrastRatio(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** Plain-language warnings shown under the designer preview. */
export function printWarnings(p: PrintSettings): string[] {
  const w: string[] = [];
  if (contrastRatio(p.ink, "#FFFFFF") < 7) w.push("The text colour is light; printed text may be hard to read.");
  if (contrastRatio(p.ink, p.tableHeaderFill) < 4.5) w.push("Table headings do not stand out from their fill colour.");
  if (contrastRatio(p.accent, "#FFFFFF") < 1.5) w.push("The accent colour is almost white and will not show on paper.");
  if (p.fontSize < 8) w.push("Text under 8 pt is hard to read on printed invoices.");
  return w;
}
