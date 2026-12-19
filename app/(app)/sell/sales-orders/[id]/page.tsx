import type { Metadata } from "next";
import { DocViewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "Sales orders" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocViewPage type="SO" params={params} />;
}
