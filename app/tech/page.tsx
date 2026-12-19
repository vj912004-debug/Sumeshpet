import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/session";
import { can } from "@/lib/permissions";
import { TechApp } from "@/components/tech/tech-app";

export default async function TechPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/tech");
  if (!can(user.permissions, "serve.site-report", "create")) {
    return <main className="mx-auto max-w-md p-6 text-sm"><h1 className="text-lg font-semibold">Technician app</h1><p className="mt-2 text-muted">Your role cannot file site reports. Ask an administrator for the technician role.</p></main>;
  }
  return <TechApp userName={user.name} />;
}
