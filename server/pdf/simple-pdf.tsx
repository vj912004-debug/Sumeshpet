import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatDate } from "@/lib/format";
import { registerFonts } from "./sales-doc-pdf";

/**
 * A plain, structured PDF for operational documents (rental agreement, challans,
 * site reports, lab reports). Content is described as blocks so each document
 * only maps its data, and the look stays consistent with the sales PDFs.
 */
const INK = "#0E1726";
const MUTED = "#4F5A6C";
const LINE = "#D5DBE3";
const AMBER = "#D9822B";
const s = StyleSheet.create({
  page: { fontFamily: ["Inter", "InterExt"] as unknown as string, fontSize: 8.5, color: INK, paddingTop: 32, paddingBottom: 48, paddingHorizontal: 34, lineHeight: 1.35 },
  row: { flexDirection: "row" },
  muted: { color: MUTED },
  label: { fontSize: 7, color: MUTED, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 3, fontWeight: 600 },
  box: { borderWidth: 0.75, borderColor: LINE, borderRadius: 3, padding: 8 },
  th: { fontSize: 7, color: MUTED, fontWeight: 600, textTransform: "uppercase", paddingVertical: 4, paddingHorizontal: 4 },
  td: { paddingVertical: 4, paddingHorizontal: 4 },
  footer: { position: "absolute", bottom: 20, left: 34, right: 34, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: MUTED },
});

export type PdfCompany = { legalName: string; gstin: string; pan: string; address: string; phone?: string | null; email?: string | null };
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

function Block({ b }: { b: PdfBlock }) {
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
          <View style={[s.row, { backgroundColor: "#EEF1F5", borderTopWidth: 0.75, borderBottomWidth: 0.75, borderColor: LINE }]}>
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
  return (
    <Document title={`${d.title} ${d.docNo}`} author={d.company.legalName} creator="Sumesh ERP">
      <Page size="A4" style={s.page} wrap>
        {d.watermark && <Text fixed style={{ position: "absolute", top: 330, left: 110, fontSize: 64, color: "#E9EDF2", transform: "rotate(-30deg)", fontWeight: 700 }}>{d.watermark.toUpperCase()}</Text>}
        <View style={[s.row, { justifyContent: "space-between", alignItems: "flex-start", borderBottomWidth: 2, borderBottomColor: INK, paddingBottom: 10, marginBottom: 10 }]}>
          <View style={{ width: "62%" }}>
            <View style={[s.row, { alignItems: "center", marginBottom: 4 }]}>
              <View style={{ width: 18, height: 18, backgroundColor: INK, borderRadius: 3, marginRight: 6, alignItems: "center", justifyContent: "center" }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: AMBER }} /></View>
              <Text style={{ fontSize: 13, fontWeight: 700 }}>{d.company.legalName}</Text>
            </View>
            <Text style={s.muted}>{d.company.address}</Text>
            <Text style={s.muted}>{[d.company.phone, d.company.email].filter(Boolean).join("  ·  ")}</Text>
            <Text style={{ marginTop: 2 }}>GSTIN <Text style={{ fontFamily: "Mono" }}>{d.company.gstin}</Text>   PAN <Text style={{ fontFamily: "Mono" }}>{d.company.pan}</Text></Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontSize: 15, fontWeight: 700 }}>{d.title.toUpperCase()}</Text>
            <Text style={{ fontFamily: "Mono", fontSize: 10, marginTop: 5 }}>{d.docNo}</Text>
            <Text style={s.muted}>Date {formatDate(d.docDate)}</Text>
          </View>
        </View>
        {d.blocks.map((b, i) => <Block key={i} b={b} />)}
        <View style={s.footer} fixed>
          <Text>{d.title} {d.docNo}{d.footerNote ? ` · ${d.footerNote}` : ""}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
