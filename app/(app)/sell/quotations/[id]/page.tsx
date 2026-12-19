import type { Metadata } from "next";
import { DocViewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "Quotations" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocViewPage type="QTN" params={params} />;
}
