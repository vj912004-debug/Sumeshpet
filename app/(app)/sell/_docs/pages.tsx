import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { loadCustomerOptions, loadDocInput, loadDocList, loadDocView, loadEditorData } from "@/server/queries/sales-docs";
import { can } from "@/lib/permissions";
import { DOC_MODULE, DOC_ROUTE } from "@/lib/config";
import type { SalesDocType } from "@/lib/doc-status";
import type { DocLineInput, SalesDocInput } from "@/lib/schemas/sell";
import { DocListView } from "@/components/sell/doc-list-view";
import { DocView } from "@/components/sell/doc-view";
import { DocEditor } from "@/components/sell/doc-editor";

type SP = Promise<Record<string, string | undefined>>;

export async function DocListPage({ type, searchParams }: { type: SalesDocType; searchParams: SP }) {
  const me = await requirePagePermission(DOC_MODULE[type]!, "view");
  const { id } = await searchParams;
  const canCreate = type !== "TI" && type !== "CN" && can(me.permissions, DOC_MODULE[type]!, "create");
  const [rows, preview, enquiryCustomers] = await Promise.all([
    loadDocList(me, type),
    id ? loadDocView(me, type, id) : null,
    type === "QTN" && canCreate ? loadCustomerOptions(me) : undefined,
  ]);
  return <DocListView type={type} rows={rows} preview={preview} canCreate={canCreate} enquiryCustomers={enquiryCustomers} />;
}

export async function DocViewPage({ type, params }: { type: SalesDocType; params: Promise<{ id: string }> }) {
  const me = await requirePagePermission(DOC_MODULE[type]!, "view");
  const { id } = await params;
  const data = await loadDocView(me, type, id);
  if (!data) notFound();
  return <DocView data={data} />;
}

export async function DocEditPage({ type, params }: { type: SalesDocType; params: Promise<{ id: string }> }) {
  const me = await requirePagePermission(DOC_MODULE[type]!, "edit");
  const { id } = await params;
  const [initial, data] = await Promise.all([loadDocInput(me, type, id), loadEditorData(me)]);
  if (!initial) notFound();
  if (initial.status !== "DRAFT") redirect(`${DOC_ROUTE[type]}/${id}`);
  return <DocEditor type={type} initial={initial} data={data} />;
}

/** New document; prefilled from ?lead= or ?customer=. */
export async function DocNewPage({ type, searchParams }: { type: SalesDocType; searchParams: SP }) {
  const me = await requirePagePermission(DOC_MODULE[type]!, "create");
  const sp = await searchParams;
  const data = await loadEditorData(me);
  let initial: SalesDocInput | null = null;
  let leadLabel: string | null = null;
  const lead = sp.lead ? await prisma.lead.findFirst({ where: { id: sp.lead, companyId: me.companyId } }) : null;
  const customerId = lead?.customerId ?? sp.customer;
  const c = customerId ? data.customers.find((x) => x.id === customerId) : undefined;
  if (lead || c) {
    leadLabel = lead?.docNo ?? null;
    const bill = c?.addresses.find((a) => a.isDefaultBilling && a.kind !== "SITE") ?? c?.addresses.find((a) => a.kind !== "SITE");
    const ship = c?.addresses.find((a) => a.isDefaultShipping) ?? bill;
    const terms = (kind: string) => data.terms.find((t) => t.kind === kind && t.isDefault)?.body ?? "";
    const firstLine: DocLineInput = { itemId: null, description: lead?.requirement ?? "", hsnSac: lead?.kind === "MACHINE" || !lead ? "84212300" : "998719", uomCode: lead?.kind === "RENTAL" ? "MONTH" : "NOS", qty: "1", rate: "0", discountPct: "0", taxRatePct: "18", sourceLineId: null };
    initial = {
      docType: type, kind: (lead?.kind as SalesDocInput["kind"]) ?? "MACHINE", docDate: new Date().toISOString().slice(0, 10),
      customerId: c?.id ?? "", billingAddressId: bill?.id ?? "", shippingAddressId: ship?.id ?? "", contactId: c?.contacts.find((p) => p.isPrimary)?.id ?? "",
      reverseCharge: false, validUntil: "", customerPoNo: "", customerPoDate: "", deliveryDate: "", subject: lead ? lead.requirement.split("\n")[0]!.slice(0, 120) : "",
      paymentTerms: terms("PAYMENT"), deliveryTerms: terms("DELIVERY"), warrantyTerms: terms("WARRANTY"), otherTerms: terms("GENERAL"), notes: "", internalNotes: "",
      lines: [firstLine],
    };
  }
  return <DocEditor type={type} initial={initial} data={data} leadId={lead?.id ?? null} leadLabel={leadLabel} />;
}
