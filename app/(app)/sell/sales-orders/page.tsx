import type { Metadata } from "next";
import { DocListPage } from "../_docs/pages";

export const metadata: Metadata = { title: "Sales orders" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocListPage type="SO" searchParams={searchParams} />;
}
