import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadJobBoard } from "@/server/queries/make";
import { JobBoard } from "@/components/make/job-board";

export const metadata: Metadata = { title: "Job cards" };
export default async function Page() {
  const me = await requirePagePermission("make.job-card", "view");
  return <JobBoard data={await loadJobBoard(me)} />;
}
