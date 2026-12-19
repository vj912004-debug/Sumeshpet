import type { Metadata } from "next";
import { PurchaseEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · Purchase indents" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseEditPage type="IND" params={params} />;
}
