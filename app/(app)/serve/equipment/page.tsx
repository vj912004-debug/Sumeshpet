import type { Metadata } from "next";
import QRCode from "qrcode";
import { requirePagePermission } from "@/server/session";
import { loadCustomerPick, loadEquipment, loadEquipmentList } from "@/server/queries/serve";
import { can } from "@/lib/permissions";
import { publicUrl } from "@/lib/public-url";
import { EquipmentList } from "@/components/serve/equipment-view";

export const metadata: Metadata = { title: "Equipment & oil trends" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("serve.equipment", "view");
  const { id } = await searchParams;
  const canEdit = can(me.permissions, "serve.equipment", "create") || can(me.permissions, "serve.equipment", "edit");
  const [rows, detail, customers] = await Promise.all([loadEquipmentList(me), id ? loadEquipment(me, id) : null, canEdit ? loadCustomerPick(me) : []]);
  const qrUrl = detail ? publicUrl(`/q/${detail.equipment.qrToken}`) : "";
  const qrSvg = detail ? await QRCode.toString(qrUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : "";
  return <EquipmentList rows={rows} preview={detail ? { ...detail, qrSvg, qrUrl } : null} customers={customers} canCreate={can(me.permissions, "serve.equipment", "create")} />;
}
