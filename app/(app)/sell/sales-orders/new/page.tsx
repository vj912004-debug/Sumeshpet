import type { Metadata } from "next";
import { DocNewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "New · Sales orders" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocNewPage type="SO" searchParams={searchParams} />;
}
