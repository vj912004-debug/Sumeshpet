import type { Metadata } from "next";
import { DocViewPage } from "../../../sell/_docs/pages";

export const metadata: Metadata = { title: "Credit note" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocViewPage type="CN" params={params} />;
}
