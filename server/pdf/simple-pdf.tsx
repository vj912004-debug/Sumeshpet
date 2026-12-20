import { createContext, useContext } from "react";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { registerFonts } from "./sales-doc-pdf";
import type { ResolvedPrint } from "../print";
import { Letterhead, PdfFooter, Watermark, pageStyle, printOf } from "./letterhead";

/**
 * A plain, structured PDF for operational documents (rental agreement, challans,
 * site reports, lab reports). Content is described as blocks so each document
 * only maps its data, and the look stays consistent with the sales PDFs.
 */
const MUTED = "#4F5A6C";
const LINE = "#D5DBE3";
const AMBER = "#D9822B";
const s = StyleSheet.create({
  row: { flexDirection: "row" },
  muted: { color: MUTED },
  label: { fontSize: 7, color: MUTED, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 3, fontWeight: 600 },
  box: { borderWidth: 0.75, borderColor: LINE, borderRadius: 3, padding: 8 },
  th: { fontSize: 7, color: MUTED, fontWeight: 600, textTransform: "uppercase", paddingVertical: 4, paddingHorizontal: 4 },
  td: { paddingVertical: 4, paddingHorizontal: 4 },
});

export type PdfCompany = { legalName: string; gstin: string; pan: string; address: string; phone?: string | null; email?: string | null; print?: ResolvedPrint | null };
export type PdfColumn = { label: string; width: string; align?: "left" | "right"; mono?: boolean };
export type PdfBlock =
  | { kind: "parties"; boxes: { label: string; lines: string[] }[] }
  | { kind: "facts"; title?: string; items: [string, string][] }
  | { kind: "table"; title?: string; columns: PdfColumn[]; rows: string[][]; empty?: string }
  | { kind: "text"; title?: string; body: string }
  | { kind: "checklist"; title: string; items: { label: string; ok: boolean; note?: string }[] }
  | { kind: "images"; title: string; srcs: (string | Buffer)[] }
  | { kind: "signatures"; left: string; right: string; rightImage?: string | Buffer | null };

export type SimplePdfData = { title: string; docNo: string; docDate: string; watermark?: string; company: PdfCompany; blocks: PdfBlock[]; footerNote?: string };

const safe = (t: string) => t.replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/→/g, "->");

const HeaderFill = createContext("#EEF1F5");

function Block({ b }: { b: PdfBlock }) {
  const fill = useContext(HeaderFill);
  switch (b.kind) {
    case "parties":
      return (
        <View style={[s.row, { gap: 8, marginBottom: 8 }]}>
          {b.boxes.map((x) => (
            <View key={x.label} style={[s.box, { flex: 1 }]}>
              <Text style={s.label}>{x.label}</Text>
              {x.lines.filter(Boolean).map((l, i) => <Text key={i} style={i === 0 ? { fontWeight: 600 } : s.muted}>{safe(l)}</Text>)}
            </View>
          ))}
        </View>
      );
    case "facts":
      return (
        <View style={{ marginBottom: 8 }} wrap={false}>
          {b.title && <Text style={s.label}>{b.title}</Text>}
          <View style={[s.row, { flexWrap: "wrap", borderTopWidth: 0.5, borderColor: LINE }]}>
            {b.items.map(([k, v]) => (
              <View key={k} style={{ width: "25%", paddingVertical: 4, paddingRight: 6, borderBottomWidth: 0.5, borderColor: LINE }}>
                <Text style={[s.muted, { fontSize: 7 }]}>{k}</Text><Text>{safe(v || "—")}</Text>
              </View>
            ))}
          </View>
        </View>
      );
    case "table":
      return (
        <View style={{ marginBottom: 8 }}>
          {b.title && <Text style={s.label}>{b.title}</Text>}
          <View style={[s.row, { backgroundColor: fill, borderTopWidth: 0.75, borderBottomWidth: 0.75, borderColor: LINE }]}>
            {b.columns.map((c) => <Text key={c.label} style={[s.th, { width: c.width, textAlign: c.align ?? "left" }]}>{c.label}</Text>)}
          </View>
          {b.rows.length === 0 && <Text style={[s.td, s.muted]}>{b.empty ?? "Nothing recorded."}</Text>}
          {b.rows.map((r, i) => (
            <View key={i} style={[s.row, { borderBottomWidth: 0.5, borderColor: LINE }]} wrap={false}>
              {b.columns.map((c, j) => <Text key={j} style={[s.td, { width: c.width, textAlign: c.align ?? "left" }, c.mono ? { fontFamily: "Mono" } : {}]}>{safe(r[j] ?? "")}</Text>)}
            </View>
          ))}
        </View>
      );
    case "text":
      return b.body ? (
        <View style={{ marginBottom: 8 }}>
          {b.title && <Text style={s.label}>{b.title}</Text>}
          <Text>{safe(b.body)}</Text>
        </View>
      ) : null;
    case "checklist":
      return (
        <View style={{ marginBottom: 8 }} wrap={false}>
          <Text style={s.label}>{b.title}</Text>
          <View style={[s.row, { flexWrap: "wrap" }]}>
            {b.items.map((it) => (
              <Text key={it.label} style={{ width: "50%", paddingVertical: 2 }}>
                <Text style={{ color: it.ok ? "#1F8A4C" : AMBER, fontWeight: 700 }}>{it.ok ? "[OK] " : "[--] "}</Text>{safe(it.label)}{it.note ? <Text style={s.muted}> — {safe(it.note)}</Text> : null}
              </Text>
            ))}
          </View>
        </View>
      );
    case "images":
      return b.srcs.length ? (
        <View style={{ marginBottom: 8 }}>
          <Text style={s.label}>{b.title}</Text>
          <View style={[s.row, { flexWrap: "wrap", gap: 6 }]}>
            {b.srcs.map((src, i) => <Image key={i} src={src} style={{ width: 160, height: 120, objectFit: "cover", borderRadius: 3 }} />)}
          </View>
        </View>
      ) : null;
    case "signatures":
      return (
        <View style={[s.row, { marginTop: 18, justifyContent: "space-between", alignItems: "flex-end" }]} wrap={false}>
          <View style={{ width: "40%" }}>
            <Text style={{ marginTop: 34, borderTopWidth: 0.75, borderColor: LINE, paddingTop: 2, color: MUTED }}>{b.left}</Text>
          </View>
          <View style={{ width: "40%", alignItems: "flex-end" }}>
            {b.rightImage ? <Image src={b.rightImage} style={{ width: 120, height: 40, objectFit: "contain" }} /> : <View style={{ height: 34 }} />}
            <Text style={{ borderTopWidth: 0.75, borderColor: LINE, paddingTop: 2, color: MUTED }}>{b.right}</Text>
          </View>
        </View>
      );
  }
}

export function SimplePdf({ d }: { d: SimplePdfData }) {
  registerFonts();
  const P = printOf(d.company.print);
  return (
    <Document title={`${d.title} ${d.docNo}`} author={d.company.legalName} creator="Sumesh ERP">
      <Page size={P.paper} style={pageStyle(P)} wrap>
        <Watermark text={d.watermark} print={P} />
        <Letterhead company={d.company} title={d.title} docNo={d.docNo} docDate={d.docDate} print={P} />
        <HeaderFill.Provider value={P.tableHeaderFill}>
          {d.blocks.map((b, i) => <Block key={i} b={b} />)}
        </HeaderFill.Provider>
        <PdfFooter left={`${d.title} ${d.docNo}${d.footerNote ? ` · ${d.footerNote}` : ""}`} print={P} />
      </Page>
    </Document>
  );
}
