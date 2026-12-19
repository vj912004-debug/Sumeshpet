import type { Metadata } from "next";
import { DocEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · Quotations" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocEditPage type="QTN" params={params} />;
}
