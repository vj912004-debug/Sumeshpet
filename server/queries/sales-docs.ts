import "server-only";
import { prisma } from "../db";
import type { CurrentUser } from "../session";
import { getBalances, getChain } from "../services/sales-docs";
import { loadExtras } from "./record";
import { can, isFieldHidden } from "@/lib/permissions";
import { availableActions, type SalesDocType } from "@/lib/doc-status";
import { conversionsFor, CONVERTIBLE_STATUSES } from "@/lib/conversions";
import { canAccessDoc } from "@/lib/doc-access";
import { DOC_ROUTE, docModule } from "@/lib/config";
import { withRevision } from "@/lib/number-series";
import { GST_STATES } from "@/lib/gstin";
import { canCancelIrn, IRN_CANCEL_HOURS } from "@/lib/einvoice";
import type { DocLineInput, SalesDocInput } from "@/lib/schemas/sell";

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export type DocListRow = {
  id: string; docNo: string; docDate: string; customerName: string; city: string; status: string; kind: string; grandTotal: string;
  validUntil: string; deliveryDate: string; customerPoNo: string; salesperson: string;
  /** tax invoices only */
  balance: string; einvoiceStatus: string | null; overdue: boolean; isAiDrafted: boolean;
};

/** Customer picker options (enquiry → quote). */
export async function loadCustomerOptions(user: CurrentUser) {
  const cs = await prisma.customer.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true } });
  return cs.map((c) => ({ value: c.id, label: c.name, hint: c.code }));
}

export async function loadDocList(user: CurrentUser, type: SalesDocType): Promise<DocListRow[]> {
  const docs = await prisma.salesDoc.findMany({
    where: { companyId: user.companyId, docType: type },
    orderBy: [{ docDate: "desc" }, { docNo: "desc" }, { revision: "desc" }],
    take: 2000,
    select: { id: true, docNo: true, revision: true, docDate: true, customerName: true, shippingAddress: true, status: true, kind: true, grandTotal: true, validUntil: true, deliveryDate: true, customerPoNo: true, salespersonId: true, paidAmount: true, einvoiceStatus: true, dueDate: true, isAiDrafted: true },
  });
  const users = await prisma.user.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true } });
  const uname = new Map(users.map((u) => [u.id, u.name]));
  const today = new Date().toISOString().slice(0, 10);
  return docs.map((d) => ({
    id: d.id, docNo: withRevision(d.docNo, d.revision), docDate: iso(d.docDate), customerName: d.customerName,
    city: ((d.shippingAddress ?? {}) as { city?: string }).city ?? "", status: d.status, kind: d.kind, grandTotal: d.grandTotal.toString(),
    validUntil: iso(d.validUntil), deliveryDate: iso(d.deliveryDate), customerPoNo: d.customerPoNo ?? "", salesperson: d.salespersonId ? (uname.get(d.salespersonId) ?? "") : "",
    balance: (Number(d.grandTotal) - Number(d.paidAmount)).toFixed(2), einvoiceStatus: d.einvoiceStatus,
    overdue: ["APPROVED", "SENT"].includes(d.status) && !!d.dueDate && iso(d.dueDate) < today && Number(d.grandTotal) - Number(d.paidAmount) > 0.5, isAiDrafted: d.isAiDrafted,
  }));
}

export async function loadDocView(user: CurrentUser, type: SalesDocType, id: string) {
  const doc = await prisma.salesDoc.findFirst({
    where: { id, companyId: user.companyId, docType: type },
    include: { lines: { orderBy: { lineNo: "asc" } }, milestones: { orderBy: { seq: "asc" } }, customer: { select: { code: true, creditLimit: true, openingBalance: true } } },
  });
  if (!doc) return null;
  const [chain, balances, approvals, revisions, extras, users, money] = await Promise.all([
    getChain(doc.id),
    getBalances(doc.id),
    prisma.approvalRequest.findMany({ where: { companyId: user.companyId, docId: doc.id }, orderBy: { createdAt: "desc" } }),
    prisma.salesDoc.findMany({ where: { companyId: user.companyId, docType: type, docNo: doc.docNo }, orderBy: { revision: "desc" }, select: { id: true, revision: true, status: true, docDate: true, grandTotal: true } }),
    loadExtras(user.companyId, "SalesDoc", [doc.id], 300, user.permissions),
    prisma.user.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true } }),
    type === "TI" || type === "CN" ? loadInvoiceMoney(user, doc) : null,
  ]);
  const uname = new Map(users.map((u) => [u.id, u.name]));
  const hideCost = isFieldHidden(user.permissions, "SalesDocLine", "unitCost");
  const hideMargin = isFieldHidden(user.permissions, "SalesDoc", "estimatedMargin");
  const mod = docModule(type, doc.kind);
  const balById = new Map(balances.map((b) => [b.lineId, b]));
  const cost = doc.lines.reduce((s, l) => s + (l.unitCost ? Number(l.unitCost) * Number(l.qty) : 0), 0);
  const hasCost = doc.lines.some((l) => l.unitCost !== null);
  const conversions = CONVERTIBLE_STATUSES.includes(doc.status) ? conversionsFor(type, doc.kind).filter((c) => canAccessDoc(user.permissions, c.to, doc.kind, "create")) : [];

  // Rental and AMC contracts are not sales documents, so they are offered as special actions.
  const special: { op: "rental" | "amc"; label: string }[] = [];
  if (type === "QTN" && CONVERTIBLE_STATUSES.includes(doc.status) && !chain.some((c) => (c.type === "RC" || c.type === "AMC") && c.status !== "CANCELLED")) {
    if (doc.kind === "RENTAL" && can(user.permissions, "rent.contract", "create")) special.push({ op: "rental", label: "Create rental contract" });
    if (doc.kind === "SERVICE" && can(user.permissions, "serve.amc", "create")) special.push({ op: "amc", label: "Create AMC contract" });
  }

  return {
    special,
    money,
    doc: {
      id: doc.id, docType: type, docNo: withRevision(doc.docNo, doc.revision), baseNo: doc.docNo, revision: doc.revision, status: doc.status, kind: doc.kind,
      docDate: iso(doc.docDate), customerId: doc.customerId, customerCode: doc.customer.code, customerName: doc.customerName, billingGstin: doc.billingGstin ?? "",
      billingAddress: (doc.billingAddress ?? {}) as Record<string, string>, shippingAddress: (doc.shippingAddress ?? {}) as Record<string, string>,
      contactName: doc.contactName ?? "", placeOfSupply: doc.placeOfSupply, placeOfSupplyName: GST_STATES[doc.placeOfSupply] ?? doc.placeOfSupply,
      isInterState: doc.isInterState, reverseCharge: doc.reverseCharge,
      subtotal: doc.subtotal.toString(), discountTotal: doc.discountTotal.toString(), taxableTotal: doc.taxableTotal.toString(), cgstTotal: doc.cgstTotal.toString(),
      sgstTotal: doc.sgstTotal.toString(), igstTotal: doc.igstTotal.toString(), taxTotal: doc.taxTotal.toString(), roundOff: doc.roundOff.toString(), grandTotal: doc.grandTotal.toString(),
      validUntil: iso(doc.validUntil), customerPoNo: doc.customerPoNo ?? "", customerPoDate: iso(doc.customerPoDate), deliveryDate: iso(doc.deliveryDate), subject: doc.subject ?? "",
      paymentTerms: doc.paymentTerms ?? "", deliveryTerms: doc.deliveryTerms ?? "", warrantyTerms: doc.warrantyTerms ?? "", otherTerms: doc.otherTerms ?? "",
      notes: doc.notes ?? "", internalNotes: doc.internalNotes ?? "", salesperson: doc.salespersonId ? (uname.get(doc.salespersonId) ?? "") : "",
      sentAt: doc.sentAt?.toISOString() ?? null, approvedAt: doc.approvedAt?.toISOString() ?? null, approvedBy: doc.approvedById ? (uname.get(doc.approvedById) ?? "") : "",
      lostReason: doc.lostReason ?? "", cancelledReason: doc.cancelledReason ?? "", isAiDrafted: doc.isAiDrafted,
      creditLimit: doc.customer.creditLimit.toString(), openingBalance: doc.customer.openingBalance.toString(),
      // Margin is computed on the server and only sent to roles allowed to see it.
      estimatedMargin: !hideMargin && !hideCost && hasCost ? (Number(doc.taxableTotal) - cost).toFixed(2) : null,
    },
    lines: doc.lines.map((l) => {
      const b = balById.get(l.id);
      return {
        id: l.id, lineNo: l.lineNo, itemId: l.itemId, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty.toString(), rate: l.rate.toString(),
        discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString(), taxableAmount: l.taxableAmount.toString(), cgst: l.cgst.toString(), sgst: l.sgst.toString(),
        igst: l.igst.toString(), lineTotal: l.lineTotal.toString(), converted: b?.converted ?? "0", remaining: b?.remaining ?? l.qty.toString(),
        ...(hideCost ? {} : { unitCost: l.unitCost?.toString() ?? null }),
      };
    }),
    milestones: doc.milestones.map((m) => ({ id: m.id, seq: m.seq, kind: m.kind, label: m.label, percent: m.percent.toString(), amount: m.amount.toString(), dueDays: m.dueDays, status: m.status })),
    approvals: approvals.map((a) => ({ id: a.id, reason: a.reason, metric: a.metric, approverRoleKey: a.approverRoleKey, status: a.status, requestedBy: a.requestedByName ?? "", decidedBy: a.decidedByName ?? "", decidedAt: a.decidedAt?.toISOString() ?? null, comment: a.comment ?? "", createdAt: a.createdAt.toISOString() })),
    revisions: revisions.map((r) => ({ id: r.id, no: withRevision(doc.docNo, r.revision), status: r.status, docDate: iso(r.docDate), grandTotal: r.grandTotal.toString(), href: `${DOC_ROUTE[type]}/${r.id}` })),
    chain,
    conversions,
    actions: availableActions(type, doc.status),
    perms: {
      edit: canAccessDoc(user.permissions, type, doc.kind, "edit"), approve: can(user.permissions, mod, "approve"), cancel: canAccessDoc(user.permissions, type, doc.kind, "cancel"),
      roleKey: user.roleKey,
      workOrder: type === "SO" && doc.kind === "MACHINE" && CONVERTIBLE_STATUSES.includes(doc.status) && can(user.permissions, "make.work-order", "create") && !chain.some((c) => c.type === "WO" && c.status !== "CANCELLED"),
    },
    extras,
  };
}

type MoneyDoc = { id: string; docType: string; kind: string; status: string; companyId: string; locationId: string | null; dueDate: Date | null; paidAmount: { toString(): string }; grandTotal: { toString(): string }; packages: unknown; transportMode: string | null; transporterName: string | null; transporterGstin: string | null; vehicleNo: string | null; lrNo: string | null; lrDate: Date | null; distanceKm: number | null; einvoiceStatus: string | null; irn: string | null; ackNo: string | null; ackDate: Date | null; einvoiceError: string | null; irnCancelledAt: Date | null; ewbNo: string | null; ewbDate: Date | null; ewbValidUntil: Date | null; ewbStatus: string | null; dispatchedAt: Date | null; commissionedOn: Date | null; commissionedBy: string | null; commissioningNotes: string | null; creditNoteReason: string | null };

/** Dispatch, e-invoice and collection details of a tax invoice / credit note. */
async function loadInvoiceMoney(user: CurrentUser, d: MoneyDoc) {
  const [locations, allocs, cnLinks, parent] = await Promise.all([
    prisma.location.findMany({ where: { companyId: user.companyId, isActive: true, kind: { in: ["STORE", "FG"] } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    prisma.receiptAllocation.findMany({ where: { invoiceId: d.id }, include: { receipt: { select: { id: true, docNo: true, date: true, status: true, mode: true } } } }),
    d.docType === "TI" ? prisma.documentLink.findMany({ where: { parentId: d.id, childType: "CN" } }) : Promise.resolve([]),
    d.docType === "CN" ? prisma.documentLink.findFirst({ where: { childId: d.id, parentType: "TI" } }) : Promise.resolve(null),
  ]);
  const cns = cnLinks.length ? await prisma.salesDoc.findMany({ where: { id: { in: cnLinks.map((l) => l.childId) } }, select: { id: true, docNo: true, docDate: true, grandTotal: true, status: true, creditNoteReason: true } }) : [];
  const posted = ["APPROVED", "SENT"].includes(d.status);
  const balance = (Number(d.grandTotal.toString()) - Number(d.paidAmount.toString())).toFixed(2);
  const pk = Array.isArray(d.packages) ? (d.packages as { no: number; description?: string; contents?: string; dimensions?: string | null; grossKg?: string | null; netKg?: string | null }[]) : [];
  return {
    locationId: d.locationId, locationName: locations.find((l) => l.id === d.locationId)?.name ?? null, locations,
    dueDate: iso(d.dueDate), paidAmount: d.paidAmount.toString(), balance, overdueDays: d.dueDate && posted && Number(balance) > 0 ? Math.max(0, Math.floor((Date.now() - d.dueDate.getTime()) / 86400000)) : 0,
    packages: pk.map((p, i) => ({ no: p.no ?? i + 1, description: p.description ?? p.contents ?? "", dimensions: p.dimensions ?? "", grossKg: p.grossKg ?? "", netKg: p.netKg ?? "" })),
    transport: { transportMode: d.transportMode ?? "", transporterName: d.transporterName ?? "", transporterGstin: d.transporterGstin ?? "", vehicleNo: d.vehicleNo ?? "", lrNo: d.lrNo ?? "", lrDate: iso(d.lrDate), distanceKm: d.distanceKm },
    einvoice: { status: d.einvoiceStatus, irn: d.irn, ackNo: d.ackNo, ackDate: d.ackDate?.toISOString() ?? null, error: d.einvoiceError, cancelledAt: d.irnCancelledAt?.toISOString() ?? null, cancellable: !!d.irn && d.einvoiceStatus === "GENERATED" && canCancelIrn(d.ackDate), windowHours: IRN_CANCEL_HOURS },
    ewb: { no: d.ewbNo, date: d.ewbDate?.toISOString() ?? null, validUntil: d.ewbValidUntil?.toISOString() ?? null, status: d.ewbStatus, cancellable: d.ewbStatus === "GENERATED" && !!d.ewbDate && Date.now() - d.ewbDate.getTime() <= 24 * 3600_000 },
    dispatchedAt: d.dispatchedAt?.toISOString() ?? null,
    commissioning: d.commissionedOn ? { on: iso(d.commissionedOn), by: d.commissionedBy ?? "", notes: d.commissioningNotes ?? "" } : null,
    creditNoteReason: d.creditNoteReason, parentInvoice: parent ? { id: parent.parentId, no: parent.parentNo } : null,
    receipts: allocs.map((a) => ({ id: a.receipt.id, docNo: a.receipt.docNo, date: iso(a.receipt.date), status: a.receipt.status, mode: a.receipt.mode, amount: a.amount.toString() })),
    creditNotes: cns.map((c) => ({ id: c.id, docNo: c.docNo, date: iso(c.docDate), amount: c.grandTotal.toString(), status: c.status, reason: c.creditNoteReason ?? "" })),
    perms: {
      dispatch: canAccessDoc(user.permissions, d.docType, d.kind, "edit"),
      creditNote: d.docType === "TI" && posted && can(user.permissions, "money.invoice", "approve"),
      receipt: posted && d.docType === "TI" && can(user.permissions, "money.receipt", "create"),
    },
  };
}

export type EditorCustomer = {
  id: string; code: string; name: string; priceListId: string | null; creditLimit: string; openingBalance: string; paymentTermsDays: number;
  addresses: { id: string; label: string; kind: string; gstin: string; city: string; stateCode: string; line1: string; isDefaultBilling: boolean; isDefaultShipping: boolean }[];
  contacts: { id: string; name: string; isPrimary: boolean }[];
};
export type EditorItem = {
  id: string; code: string; name: string; description: string; type: string; hsnSac: string; uomCode: string; ratePct: string; salePrice: string; floorPrice: string;
  prices: Record<string, string>; capacityLph: number | null; stages: number | null; mounting: string | null; optionGroup: string | null; isConfigurable: boolean;
};

export async function loadEditorData(user: CurrentUser) {
  const [company, customers, items, terms, defaultPl, openSo] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: user.companyId }, select: { stateCode: true, state: true } }),
    prisma.customer.findMany({ where: { companyId: user.companyId, isActive: true }, include: { addresses: { where: { isActive: true } }, contacts: { where: { isActive: true } } }, orderBy: { name: "asc" } }),
    prisma.item.findMany({ where: { companyId: user.companyId, isActive: true, type: { notIn: ["RAW"] } }, include: { uom: true, taxRate: true, prices: true }, orderBy: [{ type: "asc" }, { code: "asc" }] }),
    prisma.termsTemplate.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
    prisma.priceList.findFirst({ where: { companyId: user.companyId, isDefault: true, isActive: true } }),
    prisma.salesDoc.groupBy({ by: ["customerId"], where: { companyId: user.companyId, docType: "SO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } }, _sum: { grandTotal: true } }),
  ]);
  const exposure = new Map(openSo.map((o) => [o.customerId, o._sum.grandTotal?.toString() ?? "0"]));
  return {
    supplierStateCode: company.stateCode,
    defaultPriceListId: defaultPl?.id ?? null,
    customers: customers.map((c): EditorCustomer & { openSo: string } => ({
      id: c.id, code: c.code, name: c.name, priceListId: c.priceListId, creditLimit: c.creditLimit.toString(), openingBalance: c.openingBalance.toString(), paymentTermsDays: c.paymentTermsDays,
      openSo: exposure.get(c.id) ?? "0",
      addresses: c.addresses.map((a) => ({ id: a.id, label: a.label, kind: a.kind, gstin: a.gstin ?? "", city: a.city, stateCode: a.stateCode, line1: a.line1, isDefaultBilling: a.isDefaultBilling, isDefaultShipping: a.isDefaultShipping })),
      contacts: c.contacts.map((p) => ({ id: p.id, name: p.name, isPrimary: p.isPrimary })),
    })),
    items: items.map((i): EditorItem => ({
      id: i.id, code: i.code, name: i.name, description: i.description ?? "", type: i.type, hsnSac: i.hsnSac, uomCode: i.uom.code, ratePct: i.taxRate.ratePct.toString(),
      salePrice: i.salePrice.toString(), floorPrice: i.floorPrice.toString(), prices: Object.fromEntries(i.prices.map((p) => [p.priceListId, p.rate.toString()])),
      capacityLph: i.capacityLph, stages: i.stages, mounting: i.mounting, optionGroup: i.optionGroup, isConfigurable: i.isConfigurable,
    })),
    terms: terms.map((t) => ({ id: t.id, name: t.name, kind: t.kind, body: t.body, isDefault: t.isDefault })),
  };
}

/** Existing draft → editor input. */
export async function loadDocInput(user: CurrentUser, type: SalesDocType, id: string): Promise<(SalesDocInput & { status: string; docNo: string; sourceLabels: Record<string, string>; sourcePrices: Record<string, { rate: string; discountPct: string }> }) | null> {
  const d = await prisma.salesDoc.findFirst({ where: { id, companyId: user.companyId, docType: type }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!d) return null;
  const srcIds = d.lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
  const srcLines = srcIds.length ? await prisma.salesDocLine.findMany({ where: { id: { in: srcIds } }, include: { doc: { select: { docNo: true, revision: true } } } }) : [];
  return {
    id: d.id, docType: type, status: d.status, docNo: withRevision(d.docNo, d.revision), kind: d.kind as SalesDocInput["kind"], docDate: iso(d.docDate), customerId: d.customerId,
    billingAddressId: d.billingAddressId ?? "", shippingAddressId: d.shippingAddressId, contactId: d.contactId, reverseCharge: d.reverseCharge,
    validUntil: iso(d.validUntil), customerPoNo: d.customerPoNo ?? "", customerPoDate: iso(d.customerPoDate), deliveryDate: iso(d.deliveryDate), subject: d.subject ?? "",
    paymentTerms: d.paymentTerms ?? "", deliveryTerms: d.deliveryTerms ?? "", warrantyTerms: d.warrantyTerms ?? "", otherTerms: d.otherTerms ?? "", notes: d.notes ?? "", internalNotes: d.internalNotes ?? "",
    lines: d.lines.map((l): DocLineInput => ({ itemId: l.itemId, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty.toString(), rate: l.rate.toString(), discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString(), sourceLineId: l.sourceLineId })),
    sourceLabels: Object.fromEntries(srcLines.map((s) => [s.id, withRevision(s.doc.docNo, s.doc.revision)])),
    sourcePrices: Object.fromEntries(srcLines.map((s) => [s.id, { rate: s.rate.toString(), discountPct: s.discountPct.toString() }])),
  };
}
