import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadQc } from "@/server/queries/make";
import { QcView } from "@/components/make/qc-view";

export const metadata: Metadata = { title: "Quality & test certificates" };
export default async function Page() {
  const me = await requirePagePermission("make.qc", "view");
  return <QcView data={await loadQc(me)} />;
}
