import type { Metadata } from "next";
import QRCode from "qrcode";
import { requirePagePermission } from "@/server/session";
import { loadFleet, loadMachine } from "@/server/queries/rent";
import { can } from "@/lib/permissions";
import { publicUrl } from "@/lib/public-url";
import { FleetView } from "@/components/rent/fleet-view";

export const metadata: Metadata = { title: "Fleet board" };

export default async function FleetPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("rent.fleet", "view");
  const { id } = await searchParams;
  const [fleet, detail] = await Promise.all([loadFleet(me), id ? loadMachine(me, id) : null]);
  const qrSvg = detail ? await QRCode.toString(publicUrl(`/q/${detail.machine.qrToken}`), { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : null;
  return (
    <FleetView
      {...fleet}
      detail={detail ? { ...detail, qrSvg: qrSvg!, qrUrl: publicUrl(`/q/${detail.machine.qrToken}`) } : null}
      perms={{ create: can(me.permissions, "rent.fleet", "create"), edit: can(me.permissions, "rent.fleet", "edit"), contract: can(me.permissions, "rent.contract", "create") }}
    />
  );
}
