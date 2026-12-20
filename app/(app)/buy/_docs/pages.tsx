import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/session";
import { loadPurchaseEditorData, loadPurchaseInput, loadPurchaseList, loadPurchaseView, loadVendorOptions } from "@/server/queries/buy";
import { can } from "@/lib/permissions";
import { PURCHASE_MODULE, PURCHASE_ROUTE, type PurchaseDocType } from "@/lib/purchase";
import { PurchaseListView } from "@/components/buy/purchase-list-view";
import { PurchaseDocView } from "@/components/buy/purchase-doc-view";
import { PurchaseEditor } from "@/components/buy/purchase-editor";

type SP = Promise<Record<string, string | undefined>>;

export async function PurchaseListPage({ type, searchParams }: { type: PurchaseDocType; searchParams: SP }) {
  const me = await requirePagePermission(PURCHASE_MODULE[type], "view");
  const { id } = await searchParams;
  const canCreate = can(me.permissions, PURCHASE_MODULE[type], "create");
  const [rows, preview, scanVendors] = await Promise.all([
    loadPurchaseList(me, type),
    id ? loadPurchaseView(me, type, id) : null,
    type === "BILL" && canCreate ? loadVendorOptions(me) : undefined,
  ]);
  return <PurchaseListView type={type} rows={rows} preview={preview} canCreate={canCreate} scanVendors={scanVendors} />;
}

export async function PurchaseViewPage({ type, params }: { type: PurchaseDocType; params: Promise<{ id: string }> }) {
  const me = await requirePagePermission(PURCHASE_MODULE[type], "view");
  const { id } = await params;
  const data = await loadPurchaseView(me, type, id);
  if (!data) notFound();
  return <PurchaseDocView data={data} />;
}

export async function PurchaseEditPage({ type, params }: { type: PurchaseDocType; params: Promise<{ id: string }> }) {
  const me = await requirePagePermission(PURCHASE_MODULE[type], type === "GRN" || type === "BILL" ? "create" : "edit");
  const { id } = await params;
  const [initial, data] = await Promise.all([loadPurchaseInput(me, type, id), loadPurchaseEditorData(me)]);
  if (!initial) notFound();
  if (initial.status !== "DRAFT") redirect(`${PURCHASE_ROUTE[type]}/${id}`);
  return <PurchaseEditor type={type} initial={initial} data={data} />;
}

export async function PurchaseNewPage({ type }: { type: PurchaseDocType }) {
  const me = await requirePagePermission(PURCHASE_MODULE[type], "create");
  const data = await loadPurchaseEditorData(me);
  return <PurchaseEditor type={type} initial={null} data={data} />;
}
