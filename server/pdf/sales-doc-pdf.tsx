import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatDate, formatIndianNumber } from "@/lib/format";
import { amountInWords } from "@/lib/amount-words";
import { GST_STATES } from "@/lib/gstin";
import type { ResolvedPrint } from "../print";
import { Letterhead, PdfFooter, Watermark, pageStyle, printOf } from "./letterhead";

const FONT_DIR = path.join(process.cwd(), "public/fonts/pdf");
let registered = false;
export function registerFonts() {
  if (registered) return;
  // Latin + latin-ext (the ext subset carries the ₹ glyph); react-pdf falls back across the family list.
  Font.register({ family: "Inter", fonts: [400, 600, 700].map((w) => ({ src: path.join(FONT_DIR, `inter-latin-${w}-normal.woff`), fontWeight: w })) });
  Font.register({ family: "InterExt", fonts: [400, 600, 700].map((w) => ({ src: path.join(FONT_DIR, `inter-latin-ext-${w}-normal.woff`), fontWeight: w })) });
  Font.register({ family: "Mono", src: path.join(FONT_DIR, "jetbrains-mono-latin-400-normal.woff") });
  Font.registerHyphenationCallback((w) => [w]);
  registered = true;
}

const MUTED = "#4F5A6C";
const LINE = "#D5DBE3";
const s = StyleSheet.create({
  row: { flexDirection: "row" },
  muted: { color: MUTED },
  label: { fontSize: 7, color: MUTED, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 2, fontWeight: 600 },
  box: { borderWidth: 0.75, borderColor: LINE, borderRadius: 3, padding: 8 },
  th: { fontSize: 7, color: MUTED, fontWeight: 600, textTransform: "uppercase", paddingVertical: 4, paddingHorizontal: 4 },
  td: { paddingVertical: 4, paddingHorizontal: 4 },
  num: { fontFamily: "Mono", textAlign: "right" },
});

export type PdfData = {
  title: string; docNo: string; docDate: string; status: string; draft: boolean;
  company: { legalName: string; gstin: string; pan: string; cin?: string | null; address: string; phone?: string | null; email?: string | null; website?: string | null; stateCode: string };
  bank?: { bankName: string; branchName?: string | null; accountName: string; accountNumber: string; ifsc: string } | null;
  customerName: string; billingGstin: string; billing: Record<string, string>; shipping: Record<string, string>; contactName: string;
  placeOfSupply: string; isInterState: boolean; reverseCharge: boolean;
  meta: [string, string][];
  subject: string;
  lines: { lineNo: number; description: string; hsnSac: string; qty: string; uomCode: string; rate: string; discountPct: string; taxRatePct: string; taxableAmount: string; cgst: string; sgst: string; igst: string; lineTotal: string }[];
  totals: { subtotal: string; discountTotal: string; taxableTotal: string; cgstTotal: string; sgstTotal: string; igstTotal: string; roundOff: string; grandTotal: string };
  byRate: { ratePct: string; taxable: string; cgst: string; sgst: string; igst: string }[];
  terms: [string, string][];
  notes: string;
  milestones: { label: string; percent: string; amount: string }[];
  /** e-invoice details (tax invoice / credit note with an IRN) */
  einvoice?: { irn: string; ackNo: string; ackDate: string; qrDataUrl: string; ewbNo?: string | null; cancelled?: boolean } | null;
  /** print format (letterhead); the built-in look when absent */
  print?: ResolvedPrint | null;
};

const n = (v: string, d = 2) => formatIndianNumber(v, d);
/** Characters the embedded Inter subsets do not carry, mapped to safe text. */
const safeText = (t: string) => t.replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
const addr = (a: Record<string, string>) => [a.line1, a.line2, a.city, a.state && `${a.state} ${a.pincode ?? ""}`].filter(Boolean).join(", ");

export function SalesDocPdf({ d }: { d: PdfData }) {
  registerFonts();
  const W = { desc: "38%", hsn: "9%", qty: "9%", rate: "12%", disc: "6%", gst: "6%", tax: "20%" };
  const P = printOf(d.print);
  return (
    <Document title={`${d.title} ${d.docNo}`} author={d.company.legalName} creator="Sumesh ERP">
      <Page size={P.paper} style={pageStyle(P)} wrap>
        <Watermark text={d.draft ? d.status : undefined} print={d.print} />
        <Letterhead company={d.company} title={d.title} docNo={d.docNo} docDate={d.docDate} print={d.print} />

        {/* Parties */}
        <View style={[s.row, { gap: 8, marginBottom: 8 }]}>
          <View style={[s.box, { flex: 1 }]}>
            <Text style={s.label}>Bill to</Text>
            <Text style={{ fontWeight: 600 }}>{d.customerName}</Text>
            <Text style={s.muted}>{addr(d.billing)}</Text>
            {d.billingGstin ? <Text>GSTIN <Text style={{ fontFamily: "Mono" }}>{d.billingGstin}</Text></Text> : <Text style={s.muted}>Unregistered</Text>}
            {d.contactName ? <Text style={s.muted}>Kind attn: {d.contactName}</Text> : null}
          </View>
          <View style={[s.box, { flex: 1 }]}>
            <Text style={s.label}>Ship to / site</Text>
            <Text style={{ fontWeight: 600 }}>{d.customerName}</Text>
            <Text style={s.muted}>{addr(d.shipping)}</Text>
          </View>
          <View style={[s.box, { width: "30%" }]}>
            {[...d.meta, ["Place of supply", `${d.placeOfSupply} · ${GST_STATES[d.placeOfSupply] ?? ""}`] as [string, string]].map(([k, v]) => (
              <View key={k} style={{ marginBottom: 3 }}><Text style={[s.muted, { fontSize: 7 }]}>{k}</Text><Text>{v}</Text></View>
            ))}
            {d.reverseCharge && <Text style={{ marginTop: 2, color: P.accent }}>Tax payable on reverse charge</Text>}
          </View>
        </View>
        {d.einvoice ? (
          <View style={[s.box, s.row, { gap: 10, alignItems: "center", marginBottom: 8 }]}>
            <Image src={d.einvoice.qrDataUrl} style={{ width: 74, height: 74 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.label}>e-Invoice{d.einvoice.cancelled ? " (IRN cancelled)" : ""}</Text>
              <Text>IRN <Text style={{ fontFamily: "Mono", fontSize: 7 }}>{d.einvoice.irn}</Text></Text>
              <Text>Ack no. <Text style={{ fontFamily: "Mono" }}>{d.einvoice.ackNo}</Text>   Ack date {formatDate(d.einvoice.ackDate)}</Text>
              {d.einvoice.ewbNo ? <Text>E-way bill <Text style={{ fontFamily: "Mono" }}>{d.einvoice.ewbNo}</Text></Text> : null}
            </View>
          </View>
        ) : null}
        {d.subject ? <Text style={{ marginBottom: 6 }}><Text style={{ fontWeight: 600 }}>Subject: </Text>{safeText(d.subject)}</Text> : null}

        {/* Lines */}
        <View style={[s.row, { backgroundColor: P.tableHeaderFill, borderTopWidth: 0.75, borderBottomWidth: 0.75, borderColor: LINE }]} fixed>
          <Text style={[s.th, { width: "4%" }]}>#</Text>
          <Text style={[s.th, { width: W.desc }]}>Description</Text>
          <Text style={[s.th, { width: W.hsn }]}>HSN/SAC</Text>
          <Text style={[s.th, s.num, { width: W.qty }]}>Qty</Text>
          <Text style={[s.th, s.num, { width: W.rate }]}>Rate</Text>
          <Text style={[s.th, s.num, { width: W.disc }]}>Disc%</Text>
          <Text style={[s.th, s.num, { width: W.gst }]}>GST%</Text>
          <Text style={[s.th, s.num, { width: W.tax }]}>Taxable value</Text>
        </View>
        {d.lines.map((l) => (
          <View key={l.lineNo} style={[s.row, { borderBottomWidth: 0.5, borderColor: LINE }]} wrap={false}>
            <Text style={[s.td, { width: "4%", color: MUTED }]}>{l.lineNo}</Text>
            <Text style={[s.td, { width: W.desc }]}>{safeText(l.description)}</Text>
            <Text style={[s.td, { width: W.hsn, fontFamily: "Mono" }]}>{l.hsnSac}</Text>
            <Text style={[s.td, s.num, { width: W.qty }]}>{n(l.qty, Number(l.qty) % 1 ? 3 : 0)} {l.uomCode}</Text>
            <Text style={[s.td, s.num, { width: W.rate }]}>{n(l.rate)}</Text>
            <Text style={[s.td, s.num, { width: W.disc }]}>{Number(l.discountPct) ? Number(l.discountPct) : "—"}</Text>
            <Text style={[s.td, s.num, { width: W.gst }]}>{Number(l.taxRatePct)}</Text>
            <Text style={[s.td, s.num, { width: W.tax }]}>{n(l.taxableAmount)}</Text>
          </View>
        ))}

        {/* Totals + GST summary */}
        <View style={[s.row, { marginTop: 8, gap: 10 }]} wrap={false}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>GST summary</Text>
            <View style={[s.row, { borderBottomWidth: 0.5, borderColor: LINE }]}>
              <Text style={[s.th, { width: "20%" }]}>Rate</Text><Text style={[s.th, s.num, { width: "30%" }]}>Taxable</Text>
              {d.isInterState ? <Text style={[s.th, s.num, { width: "50%" }]}>IGST</Text> : <><Text style={[s.th, s.num, { width: "25%" }]}>CGST</Text><Text style={[s.th, s.num, { width: "25%" }]}>SGST</Text></>}
            </View>
            {d.byRate.map((r) => (
              <View key={r.ratePct} style={s.row}>
                <Text style={[s.td, { width: "20%" }]}>{Number(r.ratePct)}%</Text><Text style={[s.td, s.num, { width: "30%" }]}>{n(r.taxable)}</Text>
                {d.isInterState ? <Text style={[s.td, s.num, { width: "50%" }]}>{n(r.igst)}</Text> : <><Text style={[s.td, s.num, { width: "25%" }]}>{n(r.cgst)}</Text><Text style={[s.td, s.num, { width: "25%" }]}>{n(r.sgst)}</Text></>}
              </View>
            ))}
            <Text style={{ marginTop: 6 }}><Text style={{ fontWeight: 600 }}>Amount in words: </Text>{amountInWords(d.totals.grandTotal)}</Text>
          </View>
          <View style={[s.box, { width: "38%" }]}>
            {([["Gross", d.totals.subtotal], ...(Number(d.totals.discountTotal) ? [["Discount", `-${d.totals.discountTotal}`]] : []), ["Taxable value", d.totals.taxableTotal],
              ...(d.isInterState ? [["IGST", d.totals.igstTotal]] : [["CGST", d.totals.cgstTotal], ["SGST", d.totals.sgstTotal]]),
              ...(Number(d.totals.roundOff) ? [["Round off", d.totals.roundOff]] : [])] as [string, string][]).map(([k, v]) => (
              <View key={k} style={[s.row, { justifyContent: "space-between", marginBottom: 2 }]}><Text style={s.muted}>{k}</Text><Text style={{ fontFamily: "Mono" }}>{n(v)}</Text></View>
            ))}
            <View style={[s.row, { justifyContent: "space-between", borderTopWidth: 1, borderColor: P.ink, paddingTop: 4, marginTop: 2 }]}>
              <Text style={{ fontWeight: 700, fontSize: 10 }}>Grand total</Text><Text style={{ fontWeight: 700, fontSize: 10 }}>₹ {n(d.totals.grandTotal)}</Text>
            </View>
          </View>
        </View>

        {d.milestones.length > 0 && (
          <View style={{ marginTop: 10 }} wrap={false}>
            <Text style={s.label}>Payment plan</Text>
            {d.milestones.map((m) => <View key={m.label} style={s.row}><Text style={{ width: "60%" }}>{m.label}</Text><Text style={[s.num, { width: "15%" }]}>{Number(m.percent)}%</Text><Text style={[s.num, { width: "25%" }]}>{n(m.amount)}</Text></View>)}
          </View>
        )}

        {(d.terms.length > 0 || d.notes) && (
          <View style={{ marginTop: 10 }}>
            <Text style={s.label}>Terms &amp; conditions</Text>
            {d.terms.map(([k, v]) => <View key={k} style={[s.row, { marginBottom: 3 }]} wrap={false}><Text style={{ width: "18%", fontWeight: 600 }}>{k}</Text><Text style={{ width: "82%" }}>{safeText(v)}</Text></View>)}
            {d.notes ? <Text style={{ marginTop: 3 }}>{safeText(d.notes)}</Text> : null}
          </View>
        )}

        <View style={[s.row, { marginTop: 14, justifyContent: "space-between", alignItems: "flex-end" }]} wrap={false}>
          {d.bank && P.showBankDetails ? (
            <View style={[s.box, { width: "55%" }]}>
              <Text style={s.label}>Bank details</Text>
              <Text>{d.bank.accountName}</Text>
              <Text>{d.bank.bankName}{d.bank.branchName ? `, ${d.bank.branchName}` : ""}</Text>
              <Text>A/c <Text style={{ fontFamily: "Mono" }}>{d.bank.accountNumber}</Text>   IFSC <Text style={{ fontFamily: "Mono" }}>{d.bank.ifsc}</Text></Text>
            </View>
          ) : <View />}
          {P.showSignature ? (
            <View style={{ alignItems: "flex-end", width: "40%" }}>
              <Text>For {d.company.legalName}</Text>
              <Text style={{ marginTop: 28, borderTopWidth: 0.75, borderColor: LINE, paddingTop: 2, color: MUTED }}>{P.signatureLabel}</Text>
            </View>
          ) : <View />}
        </View>

        <PdfFooter left={`${d.title} ${d.docNo} · ${d.customerName}`} print={d.print} />
      </Page>
    </Document>
  );
}
