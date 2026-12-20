import { z } from "zod";
import { addDays } from "./dates";

/**
 * Pure helpers for the AI assistant (Phase 5). Used by the Claude provider
 * (shared schemas) and by the offline sandbox provider, which understands a
 * fixed set of questions in English, Hindi and Gujarati without any network.
 */

export type Lang = "en" | "hi" | "gu";

export function detectLanguage(text: string): Lang {
  if (/[\u0A80-\u0AFF]/.test(text)) return "gu";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return "en";
}

export const LANG_LABEL: Record<Lang, string> = { en: "English", hi: "हिन्दी", gu: "ગુજરાતી" };

// ── Quantities in free text ─────────────────────────────────

const DIGITS: Record<string, string> = { "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9", "૦": "0", "૧": "1", "૨": "2", "૩": "3", "૪": "4", "૫": "5", "૬": "6", "૭": "7", "૮": "8", "૯": "9" };
/** Devanagari / Gujarati digits → ASCII, so "६००० LPH" reads as 6000. */
export const asciiDigits = (s: string) => s.replace(/[०-९૦-૯]/g, (d) => DIGITS[d] ?? d);

/** Capacity in litres per hour: "6000 LPH", "6,000 lph", "6k LPH", "6000 एलपीएच". */
export function extractCapacity(text: string): number | null {
  const t = asciiDigits(text);
  const m = t.match(/(\d{1,2}(?:[,\s]?\d{3})+|\d{3,5}|\d{1,2}(?:\.\d)?\s*k)\s*(?:lph|l\/h|litres?\s*(?:per|\/)\s*h(?:ou)?r|ltr\/hr|एलपीएच|लीटर|લિટર|એલપીએચ)/i);
  if (!m) return null;
  const raw = m[1]!.toLowerCase().replace(/[,\s]/g, "");
  const n = raw.endsWith("k") ? Math.round(parseFloat(raw) * 1000) : parseInt(raw, 10);
  return Number.isFinite(n) && n >= 100 && n <= 50000 ? n : null;
}

/** 2 for double / two stage, 1 for single stage, null if not said. */
export function extractStages(text: string): 1 | 2 | null {
  if (/double|two[\s-]*stage|2[\s-]*stage|डबल|दो\s*स्टेज|ડબલ|બે\s*સ્ટેજ/i.test(text)) return 2;
  if (/single|one[\s-]*stage|1[\s-]*stage|सिंगल|एक\s*स्टेज|સિંગલ|એક\s*સ્ટેજ/i.test(text)) return 1;
  return null;
}

export function extractMounting(text: string): "TROLLEY" | "SKID" | "VEHICLE" | null {
  if (/vehicle|truck|trailer|mobile\s*van|वाहन|ट्रक|વાહન|ટ્રક/i.test(text)) return "VEHICLE";
  if (/skid|स्किड|સ્કિડ/i.test(text)) return "SKID";
  if (/trolley|ट्रॉली|ટ્રોલી/i.test(text)) return "TROLLEY";
  return null;
}

export function extractQty(text: string): number {
  const m = asciiDigits(text).match(/\b(\d{1,2})\s*(?:nos?\.?|units?|sets?|plants?|machines?)\b/i);
  const n = m ? parseInt(m[1]!, 10) : 1;
  return n >= 1 && n <= 50 ? n : 1;
}

/** Automation level asked for, by keyword in the option name ("PLC" or "Semi"). */
export function extractAutomation(text: string): "PLC" | "Semi" | null {
  if (/\bplc\b|\bhmi\b|scada|fully\s*automatic|data\s*logg/i.test(text)) return "PLC";
  if (/semi[\s-]*auto|relay/i.test(text)) return "Semi";
  return null;
}

/** Add-on keywords; each one appears in the name of an add-on item. */
export function extractAddOns(text: string): string[] {
  const out: string[] = [];
  if (/moisture|ppm|नमी|ભેજ/i.test(text)) out.push("moisture");
  if (/\bbdv\b|breakdown\s*voltage/i.test(text)) out.push("BDV");
  if (/particle|nas\s*1638/i.test(text)) out.push("particle");
  if (/flame\s*proof|flp\b|explosion/i.test(text)) out.push("Flameproof");
  if (/hose/i.test(text)) out.push("hose");
  if (/drying|dry[\s-]*out/i.test(text)) out.push("drying");
  return out;
}

// ── Dates ───────────────────────────────────────────────────

const ISO = /\b(20\d{2}-\d{2}-\d{2})\b/g;

/** Monday of the week after `today` (IST dates as yyyy-mm-dd). */
export function nextWeek(today: string): { from: string; to: string } {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 Sun
  const toMon = ((8 - dow) % 7) || 7;
  const from = addDays(today, toMon);
  return { from, to: addDays(from, 6) };
}

export function extractDateRange(text: string, today: string): { from: string; to: string; said: string } {
  const isos = [...asciiDigits(text).matchAll(ISO)].map((m) => m[1]!);
  if (isos.length >= 2) return { from: isos[0]! <= isos[1]! ? isos[0]! : isos[1]!, to: isos[0]! <= isos[1]! ? isos[1]! : isos[0]!, said: "dates given" };
  if (isos.length === 1) return { from: isos[0]!, to: addDays(isos[0]!, 6), said: "a week from the date given" };
  if (/next\s*week|अगले\s*(हफ्ते|सप्ताह)|आगामी\s*सप्ताह|આવતા\s*અઠવાડિ|આગામી\s*અઠવાડિ/i.test(text)) return { ...nextWeek(today), said: "next week" };
  if (/tomorrow|कल\b|આવતીકાલે|કાલે/i.test(text)) return { from: addDays(today, 1), to: addDays(today, 1), said: "tomorrow" };
  if (/next\s*month|अगले\s*महीने|આવતા\s*મહિને/i.test(text)) return { from: addDays(today, 1), to: addDays(today, 30), said: "the next 30 days" };
  return { from: today, to: addDays(today, 7), said: "the next 7 days" };
}

// ── Records named in free text ──────────────────────────────

export const DOC_NO_RE = /\b(SO|QTN|PI|CPO|TI|WO|RC|SC)\/\d{2}-\d{2}\/\d{3,6}\b/i;
export const SERIAL_RE = /\b[A-Z]{2,6}-[A-Z0-9]{1,6}-\d{2,6}\b/;

const STOP = new Set(["demo", "ltd", "limited", "pvt", "private", "co", "company", "the", "and", "of", "india", "industries", "corporation", "corp", "llp", "inc", "&", "m/s", "customer", "for", "what", "is", "show", "me"]);
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));

/** Best customer named in the text, by distinctive word overlap; null when nothing stands out. */
export function matchCustomer<T extends { id: string; name: string }>(text: string, customers: T[]): T | null {
  const tw = new Set(words(text));
  let best: { c: T; score: number } | null = null;
  for (const c of customers) {
    const cw = words(c.name);
    if (!cw.length) continue;
    const hits = cw.filter((w) => tw.has(w)).length;
    if (!hits) continue;
    const score = hits / cw.length + hits;
    if (!best || score > best.score) best = { c, score };
  }
  return best?.c ?? null;
}

// ── Sandbox intents ─────────────────────────────────────────

export type Intent =
  | { tool: "list_service_calls"; input: { overdueOnly: boolean; amcOnly: boolean } }
  | { tool: "get_order_status"; input: { docNo: string } }
  | { tool: "get_service_history"; input: { serial: string } }
  | { tool: "list_overdue_rentals"; input: Record<string, never> }
  | { tool: "find_available_machines"; input: { dateFrom: string; dateTo: string; minCapacityLph: number | null } }
  | { tool: "draft_quotation"; input: { customer: string; capacityLph: number | null; stages: 1 | 2 | null; mounting: string | null; automation: string | null; addOns: string[]; qty: number } }
  | { tool: "get_outstanding"; input: { customer: string | null } }
  | { tool: "business_snapshot"; input: Record<string, never> }
  | { tool: null; input: Record<string, never> };

/** What the offline sandbox thinks the question asks for. Order matters: the most specific checks come first. */
export function parseIntent(text: string, today: string): Intent {
  const t = asciiDigits(text);
  const doc = t.match(DOC_NO_RE);
  const wantsDraft = /\bdraft\b|\bquot(e|ation)\b|\boffer\b|ड्राफ्ट|कोटेशन|ऑफर|ડ્રાફ્ટ|ક્વોટેશન|ઓફર/i.test(t);
  if (wantsDraft && !doc) {
    return { tool: "draft_quotation", input: { customer: t, capacityLph: extractCapacity(t), stages: extractStages(t), mounting: extractMounting(t), automation: extractAutomation(t), addOns: extractAddOns(t), qty: extractQty(t) } };
  }
  if (doc) return { tool: "get_order_status", input: { docNo: doc[0].toUpperCase() } };
  const serial = t.match(SERIAL_RE);
  if (serial || /history|इतिहास|हिस्ट्री|ઇતિહાસ|હિસ્ટરી/i.test(t)) {
    if (serial) return { tool: "get_service_history", input: { serial: serial[0] } };
  }
  const rentalWord = /rent|hire|rental|किराय|किराए|रेंट|ભાડ|રેન્ટ/i.test(t);
  if (rentalWord && /overdue|late|not\s*returned|past\s*due|return\s*due|ओवरड्यू|देरी|वापस\s*नहीं|ઓવરડ્યુ|મોડું|પરત\s*નથી/i.test(t)) return { tool: "list_overdue_rentals", input: {} };
  if (/\bamc\b|visit|service\s*call|complaint|breakdown|विज़िट|विजिट|सर्विस|शिकायत|વિઝિટ|સર્વિસ|ફરિયાદ/i.test(t)) {
    return { tool: "list_service_calls", input: { overdueOnly: /overdue|late|sla|breach|ओवरड्यू|देर|મોડ|ઓવરડ્યુ/i.test(t), amcOnly: /\bamc\b/i.test(t) } };
  }
  if (/free|available|idle|vacant|spare\s*machine|खाली|उपलब्ध|फ्री|ફ્રી|ખાલી|ઉપલબ્ધ/i.test(t)) {
    const r = extractDateRange(t, today);
    const cap = asciiDigits(t).match(/(?:above|over|more\s*than|at\s*least|min(?:imum)?|>=?|से\s*ऊपर|થી\s*વધુ)\s*(\d{3,5})|(\d{3,5})\s*(?:lph)?\s*(?:से\s*ऊपर|से\s*ज़्यादा|थी\s*वधु|થી\s*વધુ|and\s*above|\+)/i);
    return { tool: "find_available_machines", input: { dateFrom: r.from, dateTo: r.to, minCapacityLph: cap ? parseInt(cap[1] ?? cap[2]!, 10) : extractCapacity(t) } };
  }
  if (/outstanding|dues?\b|owe|receivable|balance|pending\s*payment|बकाया|उधार|बाकी\s*(रकम|पैसा|भुगतान)|भुगतान|બાકી\s*(રકમ|ચુકવણી)|લેણ|ઉઘરાણી|ચુકવણી/i.test(t)) {
    return { tool: "get_outstanding", input: { customer: t } };
  }
  if (/summary|snapshot|briefing|how\s*(is|are)\s*(the\s*)?business|today'?s\s*numbers|सारांश|आज\s*का\s*हाल|कारोबार|બિઝનેસ|સારાંશ|આજનો\s*હિસાબ/i.test(t)) return { tool: "business_snapshot", input: {} };
  return { tool: null, input: {} };
}

// ── Vendor bill extraction (shared by Claude and the sandbox) ─────

export const billExtractionSchema = z.object({
  vendorName: z.string().nullable(),
  vendorGstin: z.string().nullable(),
  invoiceNo: z.string().nullable(),
  /** yyyy-mm-dd */
  invoiceDate: z.string().nullable(),
  lines: z.array(z.object({
    description: z.string(),
    hsnSac: z.string().nullable(),
    qty: z.number(),
    uom: z.string().nullable(),
    rate: z.number(),
    taxRatePct: z.number().nullable(),
  })),
  grandTotal: z.number().nullable(),
  /** what could not be read with confidence, in plain words */
  warnings: z.array(z.string()),
});
export type BillExtraction = z.infer<typeof billExtractionSchema>;

export const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/;

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "05/12/2026", "05-12-26", "5 Dec 2026", "2026-12-05" → "2026-12-05" (Indian day-first order). */
export function parseIndianDate(s: string): string | null {
  const iso = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (dmy) {
    const d = +dmy[1]!, m = +dmy[2]!, y = dmy[3]!.length === 2 ? 2000 + +dmy[3]! : +dmy[3]!;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const named = s.match(/\b(\d{1,2})[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]*(20\d{2})\b/i);
  if (named) return `${named[3]}-${String(MONTHS[named[2]!.toLowerCase()]).padStart(2, "0")}-${String(+named[1]!).padStart(2, "0")}`;
  return null;
}

/**
 * Sandbox bill reader: pulls fields out of the text layer of a bill (a text PDF
 * or plain text). It cannot read photos; Claude does that when configured.
 * Line rows look like "Description  HSN  Qty  UOM  Rate  GST%".
 */
export function parseBillText(text: string): BillExtraction {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const all = lines.join("\n");
  const warnings: string[] = [];
  const gstin = all.match(GSTIN_RE)?.[0] ?? null;
  const invNo = all.match(/(?:invoice|bill|inv)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]{1,30})/i)?.[1] ?? null;
  const dateLine = lines.find((l) => /date/i.test(l) && parseIndianDate(l)) ?? null;
  const invoiceDate = dateLine ? parseIndianDate(dateLine) : null;
  const vendorLine = lines.find((l) => /^(?:from|vendor|supplier|seller)\s*[:\-]/i.test(l));
  const vendorName = vendorLine ? vendorLine.replace(/^(?:from|vendor|supplier|seller)\s*[:\-]\s*/i, "").trim() || null : (lines[0] && !/invoice/i.test(lines[0]) ? lines[0] : lines[1] ?? null);
  const rows: BillExtraction["lines"] = [];
  const rowRe = /^(.+?)\s+(\d{4,8})\s+(\d+(?:\.\d{1,3})?)\s+([A-Za-z]{2,5})\s+(\d[\d,]*(?:\.\d{1,2})?)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/;
  for (const l of lines) {
    const m = l.match(rowRe);
    if (m) rows.push({ description: m[1]!.replace(/^\d+[.)]\s*/, "").trim(), hsnSac: m[2]!, qty: parseFloat(m[3]!), uom: m[4]!.toUpperCase(), rate: parseFloat(m[5]!.replace(/,/g, "")), taxRatePct: parseFloat(m[6]!) });
  }
  const totalLine = [...lines].reverse().find((l) => /(grand\s*total|total\s*amount|invoice\s*total|net\s*amount)/i.test(l));
  const total = totalLine?.match(/(\d[\d,]*(?:\.\d{1,2})?)\s*$/)?.[1];
  if (!gstin) warnings.push("Vendor GSTIN not found.");
  if (!invNo) warnings.push("Invoice number not found.");
  if (!invoiceDate) warnings.push("Invoice date not found.");
  if (!rows.length) warnings.push("No item lines could be read; add them by hand.");
  return { vendorName, vendorGstin: gstin, invoiceNo: invNo, invoiceDate, lines: rows, grandTotal: total ? parseFloat(total.replace(/,/g, "")) : null, warnings };
}

/** Printable text runs in a file (works for text PDFs with uncompressed content and plain text). */
export function printableText(buf: Uint8Array): string {
  const s = Buffer.from(buf).toString("latin1");
  // PDF text operators: (text) Tj and [(te)(xt)] TJ, one output line per BT…ET block or Td move
  if (s.startsWith("%PDF")) {
    const out: string[] = [];
    for (const block of s.match(/BT[\s\S]*?ET/g) ?? []) {
      const parts: string[] = [];
      for (const m of block.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ|(T\*|Td|TD|')/g)) {
        if (m[3]) { parts.push("\n"); continue; }
        const raw = m[1] ?? (m[2] ?? "").match(/\(((?:\\.|[^\\)])*)\)/g)?.map((x) => x.slice(1, -1)).join("") ?? "";
        parts.push(raw.replace(/\\([()\\])/g, "$1"));
      }
      out.push(parts.join("").trim());
    }
    return out.join("\n");
  }
  return s.replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF]+/g, "\n");
}

// ── Enquiry e-mail → quote request ───────────────────────────

export const enquiryExtractionSchema = z.object({
  customerName: z.string().nullable(),
  contactName: z.string().nullable(),
  capacityLph: z.number().nullable(),
  stages: z.number().nullable(),
  mounting: z.enum(["TROLLEY", "SKID", "VEHICLE"]).nullable(),
  qty: z.number(),
  automation: z.enum(["PLC", "Semi"]).nullable(),
  addOns: z.array(z.string()),
  /** short subject line for the quotation */
  subject: z.string(),
  /** covering letter that answers the enquiry, in the enquiry's language */
  coverNote: z.string(),
  deliveryNeededBy: z.string().nullable(),
  openQuestions: z.array(z.string()),
});
export type EnquiryExtraction = z.infer<typeof enquiryExtractionSchema>;

/** Sandbox enquiry reader: keyword extraction plus a template covering note. */
export function parseEnquiryText(text: string, company: string): EnquiryExtraction {
  const cap = extractCapacity(text);
  const stages = extractStages(text);
  const mounting = extractMounting(text);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const signIdx = lines.findIndex((l) => /^(regards|thanks|thank you|warm regards|best regards|sincerely)\b/i.test(l));
  const contactName = signIdx >= 0 ? lines[signIdx + 1] ?? null : null;
  const customerName = signIdx >= 0 ? lines.slice(signIdx + 2).find((l) => /ltd|limited|pvt|llp|corporation|discom|board|works|electric|power|transformer|company/i.test(l)) ?? null : null;
  const openQuestions: string[] = [];
  if (!cap) openQuestions.push("Capacity (LPH) is not stated.");
  if (!stages) openQuestions.push("Single or double stage is not stated; double stage assumed for transformer oil.");
  if (!mounting) openQuestions.push("Mounting (trolley, skid or vehicle) is not stated.");
  const by = text.match(/(?:by|before|within)\s+(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}\s+\w+\s+20\d{2}|\d+\s*(?:weeks?|days?|months?))/i)?.[1] ?? null;
  const model = `${cap ? `${cap.toLocaleString("en-IN")} LPH ` : ""}${(stages ?? 2) === 2 ? "double" : "single"} stage transformer oil filtration plant`;
  return {
    customerName, contactName, capacityLph: cap, stages: stages ?? 2, mounting, qty: extractQty(text), automation: extractAutomation(text), addOns: extractAddOns(text),
    subject: `Offer for ${model}`,
    coverNote: `Dear ${contactName ?? "Sir/Madam"},\n\nThank you for your enquiry. We are pleased to offer our ${model}${mounting ? `, ${mounting.toLowerCase()} mounted` : ""}, as detailed below. The plant degasses, dehydrates and filters transformer oil to IS 1866 / IEC 60422 limits.\n\nPlease let us know if you need any change in scope.\n\nRegards,\n${company}`,
    deliveryNeededBy: by, openQuestions,
  };
}
