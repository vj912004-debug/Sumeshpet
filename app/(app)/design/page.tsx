import type { Metadata } from "next";
import { requireUser } from "@/server/session";
import { DesignGallery } from "./gallery";

export const metadata: Metadata = { title: "Design system" };

export default async function DesignPage() {
  await requireUser();
  return <DesignGallery />;
}
