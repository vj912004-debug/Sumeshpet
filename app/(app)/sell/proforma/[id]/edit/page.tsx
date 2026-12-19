import type { Metadata } from "next";
import { DocEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · Proforma invoices" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocEditPage type="PI" params={params} />;
}
