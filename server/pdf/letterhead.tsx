import { Image, Text, View } from "@react-pdf/renderer";
import { formatDate } from "@/lib/format";
import { DEFAULT_PRINT } from "@/lib/print-template";
import type { ResolvedPrint } from "../print";

/** Shared letterhead for every PDF, driven by the print format (Settings → Print formats). */
export const MUTED = "#4F5A6C";
export const LINE = "#D5DBE3";

export type LetterheadCompany = { legalName: string; gstin: string; pan: string; cin?: string | null; address: string; phone?: string | null; email?: string | null; website?: string | null };

export const printOf = (p?: ResolvedPrint | null): ResolvedPrint => p ?? { ...DEFAULT_PRINT, logo: null };

function Mark({ p }: { p: ResolvedPrint }) {
  if (p.logo) return <Image src={p.logo} style={{ width: p.logoWidth, maxHeight: 48, objectFit: "contain", marginRight: 8 }} />;
  if (!p.showMark) return null;
  return (
    <View style={{ width: 18, height: 18, backgroundColor: p.ink, borderRadius: 3, marginRight: 6, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.accent }} />
    </View>
  );
}

export function Letterhead({ company, title, docNo, docDate, print }: { company: LetterheadCompany; title: string; docNo: string; docDate: string; print?: ResolvedPrint | null }) {
  const p = printOf(print);
  const contact = [company.phone, company.email, company.website].filter(Boolean).join("  ·  ");
  const tax = (
    <Text style={{ marginTop: 2 }}>GSTIN <Text style={{ fontFamily: "Mono" }}>{company.gstin}</Text>   PAN <Text style={{ fontFamily: "Mono" }}>{company.pan}</Text>{company.cin ? `   CIN ${company.cin}` : ""}</Text>
  );
  const titleBlock = (align: "flex-end" | "center") => (
    <View style={{ alignItems: align }}>
      <Text style={{ fontSize: 15, fontWeight: 700, letterSpacing: 0.2 }}>{title.toUpperCase()}</Text>
      <Text style={{ fontFamily: "Mono", fontSize: 10, marginTop: 5 }}>{docNo}</Text>
      <Text style={{ color: MUTED }}>Date {formatDate(docDate)}</Text>
    </View>
  );
  const rule = { borderBottomWidth: 2, borderBottomColor: p.ink, paddingBottom: 10, marginBottom: 10 };
  const accentBar = <View style={{ height: 3, backgroundColor: p.accent, marginBottom: 8, borderRadius: 1 }} fixed />;

  if (p.layout === "centered") {
    return (
      <View>
        {accentBar}
        <View style={[{ alignItems: "center" }, rule]}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
            <Mark p={p} />
            <Text style={{ fontSize: p.companyNameSize, fontWeight: 700 }}>{company.legalName}</Text>
          </View>
          {p.tagline ? <Text style={{ color: p.accent, fontWeight: 600 }}>{p.tagline}</Text> : null}
          <Text style={{ color: MUTED, textAlign: "center" }}>{company.address}</Text>
          {p.showContactLine && contact ? <Text style={{ color: MUTED }}>{contact}</Text> : null}
          {p.showTaxIds ? tax : null}
          {p.headerLines.map((l, i) => <Text key={i} style={{ color: MUTED, fontSize: 7.5 }}>{l}</Text>)}
        </View>
        <View style={{ alignItems: "center", marginBottom: 8 }}>{titleBlock("center")}</View>
      </View>
    );
  }
  return (
    <View>
      {accentBar}
      <View style={[{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }, rule]}>
        <View style={{ width: "62%" }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
            <Mark p={p} />
            <Text style={{ fontSize: p.companyNameSize, fontWeight: 700 }}>{company.legalName}</Text>
          </View>
          {p.tagline ? <Text style={{ color: p.accent, fontWeight: 600, marginBottom: 1 }}>{p.tagline}</Text> : null}
          <Text style={{ color: MUTED }}>{company.address}</Text>
          {p.showContactLine && contact ? <Text style={{ color: MUTED }}>{contact}</Text> : null}
          {p.showTaxIds ? tax : null}
          {p.headerLines.map((l, i) => <Text key={i} style={{ color: MUTED, fontSize: 7.5 }}>{l}</Text>)}
        </View>
        {titleBlock("flex-end")}
      </View>
    </View>
  );
}

export function PdfFooter({ left, print }: { left: string; print?: ResolvedPrint | null }) {
  const p = printOf(print);
  return (
    <View style={{ position: "absolute", bottom: 18, left: p.margin, right: p.margin, fontSize: 7, color: MUTED }} fixed>
      {p.footerText ? <Text style={{ textAlign: "center", marginBottom: 2 }}>{p.footerText}</Text> : null}
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text>{left}</Text>
        {p.showPageNumbers ? <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} /> : <Text />}
      </View>
    </View>
  );
}

export function Watermark({ text, print }: { text?: string; print?: ResolvedPrint | null }) {
  const p = printOf(print);
  if (!text || !p.watermarkDrafts) return null;
  return <Text fixed style={{ position: "absolute", top: 330, left: 110, fontSize: 64, color: "#E9EDF2", transform: "rotate(-30deg)", fontWeight: 700 }}>{text.toUpperCase()}</Text>;
}

export const pageStyle = (p: ResolvedPrint) => ({ fontFamily: ["Inter", "InterExt"] as unknown as string, fontSize: p.fontSize, color: p.ink, paddingTop: 28, paddingBottom: p.footerText ? 56 : 48, paddingHorizontal: p.margin, lineHeight: 1.35 });
