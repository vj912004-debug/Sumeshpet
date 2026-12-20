import { prisma } from "../db";
import { writeAudit } from "../audit";
import { saveSalesDoc } from "../services/sales-docs";
import { savePurchaseDoc } from "../services/purchases";
import { configure, type ConfigItem } from "@/lib/configurator";
import { todayIst } from "@/lib/dates";
import { BusinessError, type ServiceCtx } from "../services/types";

/**
 * Draft-only actions of the AI assistant (critical rule 9). Each one creates a
 * DRAFT document flagged isAiDrafted, through the same services a person uses,
 * so numbering, tax, validation and audit are identical. Nothing is submitted,
 * approved, posted or sent here.
 */

export type QuoteRequest = {
  customerId: string;
  capacityLph: number | null;
  stages: number | null;
  mounting: string | null;
  automation: string | null;
  addOns: string[];
  qty?: number;
  subject?: string | null;
  coverNote?: string | null;
  source: string;
};

const MOUNT_ORDER = ["TROLLEY", "SKID", "VEHICLE"];

export async function plantCatalogue(companyId: string, priceListId: string | null) {
  const items = await prisma.item.findMany({
    where: { companyId, isActive: true, OR: [{ isConfigurable: true }, { type: "OPTION" }] },
    include: { prices: priceListId ? { where: { priceListId } } : false, uom: true, taxRate: true },
    orderBy: [{ capacityLph: "asc" }, { code: "asc" }],
  });
  return items;
}

/** Pick the standard model nearest to what was asked (exact capacity; stages and mounting fall back sensibly). */
export function resolveModel(items: ConfigItem[], req: { capacityLph: number | null; stages: number | null; mounting: string | null }) {
  const bases = items.filter((i) => i.isConfigurable && i.capacityLph);
  if (!req.capacityLph) return { error: `Which capacity? Standard models: ${[...new Set(bases.map((b) => b.capacityLph))].map((c) => `${c!.toLocaleString("en-IN")} LPH`).join(", ")}.` };
  const atCap = bases.filter((b) => b.capacityLph === req.capacityLph);
  if (!atCap.length) {
    const caps = [...new Set(bases.map((b) => b.capacityLph!))].sort((a, b) => a - b);
    const near = caps.reduce((p, c) => (Math.abs(c - req.capacityLph!) < Math.abs(p - req.capacityLph!) ? c : p), caps[0] ?? 0);
    return { error: `There is no standard ${req.capacityLph.toLocaleString("en-IN")} LPH model. Nearest standard capacity: ${near.toLocaleString("en-IN")} LPH.` };
  }
  const stages = req.stages && atCap.some((b) => (b.stages ?? 1) === req.stages) ? req.stages : atCap.some((b) => b.stages === 2) ? 2 : (atCap[0]!.stages ?? 1);
  const withStages = atCap.filter((b) => (b.stages ?? 1) === stages);
  const mounting = req.mounting && withStages.some((b) => (b.mounting ?? "TROLLEY") === req.mounting) ? req.mounting : MOUNT_ORDER.find((m) => withStages.some((b) => (b.mounting ?? "TROLLEY") === m)) ?? "TROLLEY";
  const notes: string[] = [];
  if (req.stages && req.stages !== stages) notes.push(`No ${req.stages === 2 ? "double" : "single"} stage model at this capacity; ${stages === 2 ? "double" : "single"} stage used.`);
  if (req.mounting && req.mounting !== mounting) notes.push(`No ${req.mounting.toLowerCase()} version; ${mounting.toLowerCase()} used.`);
  return { capacityLph: req.capacityLph, stages, mounting, notes };
}

export async function draftQuotation(ctx: ServiceCtx, req: QuoteRequest) {
  const customer = await prisma.customer.findFirst({ where: { id: req.customerId, companyId: ctx.companyId, isActive: true }, include: { addresses: { where: { isActive: true } }, contacts: { where: { isActive: true } } } });
  if (!customer) throw new BusinessError("Customer not found or inactive.");
  const billing = customer.addresses.find((a) => a.isDefaultBilling && a.kind !== "SITE") ?? customer.addresses.find((a) => a.kind !== "SITE");
  if (!billing) throw new BusinessError(`${customer.name} has no billing address. Add one in the customer master first.`);
  const shipping = customer.addresses.find((a) => a.isDefaultShipping) ?? billing;
  const contact = customer.contacts.find((c) => c.isPrimary) ?? customer.contacts[0];
  const priceListId = customer.priceListId ?? (await prisma.priceList.findFirst({ where: { companyId: ctx.companyId, isDefault: true, isActive: true } }))?.id ?? null;

  const rows = await plantCatalogue(ctx.companyId, priceListId);
  const items: ConfigItem[] = rows.map((i) => ({ id: i.id, code: i.code, name: i.name, type: i.type, capacityLph: i.capacityLph, stages: i.stages, mounting: i.mounting, optionGroup: i.optionGroup, isConfigurable: i.isConfigurable, salePrice: i.salePrice.toString(), priceListRate: Array.isArray(i.prices) && i.prices[0] ? i.prices[0].rate.toString() : null }));
  const model = resolveModel(items, req);
  if ("error" in model) throw new BusinessError(model.error ?? "Could not pick a model.");
  const automation = req.automation ? items.find((i) => i.optionGroup === "AUTOMATION" && i.name.toLowerCase().includes(req.automation!.toLowerCase())) : undefined;
  const addOnIds = req.addOns.map((k) => items.find((i) => i.optionGroup === "ADDON" && i.name.toLowerCase().includes(k.toLowerCase()))?.id).filter((x): x is string => !!x);
  const cfg = configure(items, { capacityLph: model.capacityLph, stages: model.stages, mounting: model.mounting, automationId: automation?.id ?? null, addOnIds: [...new Set(addOnIds)] });
  if ("error" in cfg) throw new BusinessError(cfg.error);

  const byId = new Map(rows.map((r) => [r.id, r]));
  const qty = String(Math.max(1, Math.min(50, req.qty ?? 1)));
  const terms = await prisma.termsTemplate.findMany({ where: { companyId: ctx.companyId, isActive: true, isDefault: true } });
  const term = (k: string) => terms.find((t) => t.kind === k)?.body ?? null;
  const today = todayIst();

  return prisma.$transaction(async (tx) => {
    const doc = await saveSalesDoc(ctx, {
      docType: "QTN", kind: "MACHINE", docDate: today, customerId: customer.id, billingAddressId: billing.id, shippingAddressId: shipping.id, contactId: contact?.id ?? null,
      subject: req.subject || `Offer for ${cfg.lines[0]!.name}`, notes: req.coverNote || null,
      paymentTerms: term("PAYMENT"), deliveryTerms: term("DELIVERY"), warrantyTerms: term("WARRANTY"), otherTerms: term("GENERAL"),
      internalNotes: `Drafted by the AI assistant (${req.source}). Check model, options, price and terms before submitting.${model.notes.length ? ` ${model.notes.join(" ")}` : ""}`,
      lines: cfg.lines.map((l) => {
        const it = byId.get(l.itemId)!;
        return { itemId: it.id, description: it.description ? `${it.name}\n${it.description}` : it.name, hsnSac: it.hsnSac, uomCode: it.uom.code, qty, rate: l.rate, discountPct: "0", taxRatePct: String(Number(it.taxRate.ratePct)) };
      }),
    }, tx);
    const flagged = await tx.salesDoc.update({ where: { id: doc.id }, data: { isAiDrafted: true } });
    await writeAudit({ companyId: ctx.companyId, branchId: ctx.branchId, user: ctx.user, action: "ai_draft", entity: "SalesDoc", entityId: doc.id, label: `Quotation ${doc.docNo}`, after: { source: req.source, lines: cfg.lines.map((l) => l.code) } }, tx);
    return { id: flagged.id, docNo: flagged.docNo, customerName: flagged.customerName, grandTotal: flagged.grandTotal.toString(), lines: cfg.lines.map((l) => l.name), notes: model.notes, href: `/sell/quotations/${flagged.id}` };
  });
}

export type BillDraftInput = {
  vendorId: string;
  invoiceNo: string;
  invoiceDate: string | null;
  lines: { itemId: string | null; description: string; hsnSac: string; uomCode: string; qty: string; rate: string; taxRatePct: string }[];
  scanKey?: string | null;
  fileName?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
  warnings: string[];
};

/** Purchase bill draft from a scanned vendor invoice. Stays a draft until a person checks and submits it (3-way match runs then). */
export async function draftPurchaseBill(ctx: ServiceCtx, input: BillDraftInput) {
  const today = todayIst();
  return prisma.$transaction(async (tx) => {
    const doc = await savePurchaseDoc(ctx, {
      docType: "BILL", docDate: today, vendorId: input.vendorId, vendorInvoiceNo: input.invoiceNo, vendorInvoiceDate: input.invoiceDate || null,
      notes: `Drafted from a scanned bill by the AI assistant. Check every field against the original (attached) before submitting.${input.warnings.length ? `\nNot read with confidence: ${input.warnings.join(" ")}` : ""}`,
      lines: input.lines.map((l) => ({ ...l, discountPct: "0" })),
    }, tx);
    await tx.purchaseDoc.update({ where: { id: doc.id }, data: { isAiDrafted: true } });
    if (input.scanKey) {
      await tx.attachment.create({ data: { companyId: ctx.companyId, branchId: ctx.branchId, entity: "PurchaseDoc", entityId: doc.id, fileName: input.fileName ?? "scanned-bill", contentType: input.contentType ?? "application/octet-stream", sizeBytes: input.sizeBytes ?? 0, storageKey: input.scanKey, createdById: ctx.user?.id } });
    }
    await writeAudit({ companyId: ctx.companyId, branchId: ctx.branchId, user: ctx.user, action: "ai_draft", entity: "PurchaseDoc", entityId: doc.id, label: `Purchase bill ${doc.docNo}`, after: { source: "bill scan", vendorInvoiceNo: input.invoiceNo, lines: input.lines.length } }, tx);
    return { id: doc.id, docNo: doc.docNo, href: `/buy/bills/${doc.id}/edit` };
  });
}
