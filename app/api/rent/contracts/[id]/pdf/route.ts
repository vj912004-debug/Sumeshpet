import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { formatDate, formatIndianNumber } from "@/lib/format";
import { CONTRACT_STATUS_LABEL } from "@/lib/rent-serve";
import { addrLine, pdfCompany, simplePdfResponse } from "@/server/pdf/respond";

export const runtime = "nodejs";
const BASIS: Record<string, string> = { DAY: "per day", WEEK: "per week", MONTH: "per month" };

/** Rental agreement. Contains only customer-facing values (no cost or margin). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "rent.contract", "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const c = await prisma.rentalContract.findFirst({
    where: { id, companyId: user.companyId },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { machine: { select: { code: true, serialNo: true } } } }, amendments: { orderBy: { seq: "asc" } } },
  });
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const n = (v: unknown) => formatIndianNumber(String(v), 2);
  const basis = BASIS[c.billingBasis] ?? c.billingBasis;
  const res = await simplePdfResponse(req, {
    title: "Rental agreement", docNo: c.docNo, docDate: c.docDate.toISOString(), company: await pdfCompany(user.companyId),
    watermark: ["DRAFT", "CANCELLED"].includes(c.status) ? CONTRACT_STATUS_LABEL[c.status] : undefined, footerNote: c.customerName,
    blocks: [
      { kind: "parties", boxes: [
        { label: "Hirer (bill to)", lines: [c.customerName, addrLine(c.billingAddress), c.billingGstin ? `GSTIN ${c.billingGstin}` : "Unregistered", c.contactName ? `Kind attn: ${c.contactName}` : ""] },
        { label: "Site", lines: [c.customerName, addrLine(c.siteAddress), `Place of supply: ${c.placeOfSupply}`] },
      ] },
      { kind: "facts", title: "Hire period", items: [
        ["Start", formatDate(c.startDate)], ["End (as signed)", formatDate(c.endDate)], ["Current end", formatDate(c.currentEndDate)], ["Minimum period", `${c.minDays} days`],
        ["Billing", `Monthly, rate ${basis}`], ["Security deposit", `₹ ${n(c.depositAmount)}`], ["Transport (to and fro)", `₹ ${n(c.transportCharges)}`],
        ["Your PO", c.customerPoNo ? `${c.customerPoNo}${c.customerPoDate ? ` / ${formatDate(c.customerPoDate)}` : ""}` : "—"],
      ] },
      { kind: "table", title: "Machines on hire", columns: [
        { label: "#", width: "5%" }, { label: "Machine", width: "40%" }, { label: "Asset / serial", width: "25%", mono: true }, { label: "SAC", width: "10%", mono: true }, { label: `Rate (${basis})`, width: "20%", align: "right", mono: true },
      ], rows: c.lines.filter((l) => l.status !== "CANCELLED").map((l) => [String(l.lineNo), l.description, `${l.machine.code} / ${l.machine.serialNo}`, l.hsnSac, n(l.rate)]) },
      ...(c.operatorRequired ? [{ kind: "text" as const, title: "Operator", body: `An operator is provided at ₹ ${n(c.operatorDayRate)} per day.` }] : []),
      { kind: "table", title: "Amendments", empty: "No amendments.", columns: [{ label: "#", width: "6%" }, { label: "Kind", width: "16%" }, { label: "From", width: "16%" }, { label: "To", width: "16%" }, { label: "Reason", width: "46%" }],
        rows: c.amendments.map((a) => [String(a.seq), a.kind === "EXTENSION" ? "Extension" : "Early end", formatDate(a.oldEndDate), formatDate(a.newEndDate), a.reason]) },
      { kind: "text", title: "Terms", body: [
        `Rent is charged from the date of dispatch to the date of return, subject to a minimum of ${c.minDays} days. Part months are charged pro-rata by days. GST is extra as applicable.`,
        "The hirer is responsible for the machines while on site. Damage or missing parts found on return are charged at assessed value and may be deducted from the deposit.",
        "Extensions are recorded as amendments to this agreement.", c.terms ?? "",
      ].filter(Boolean).join("\n\n") },
      { kind: "text", title: "Notes", body: c.notes ?? "" },
      { kind: "signatures", left: "Accepted for the hirer", right: "Authorised signatory" },
    ],
  });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "RentalContract", entityId: c.id, label: c.docNo });
  return res;
}
