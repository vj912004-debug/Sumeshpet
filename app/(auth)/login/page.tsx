import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser, getPortalUser } from "@/server/session";
import { Logo } from "@/components/shell/rail";
import { LoginForm } from "./login-form";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { setupProblems, setupWarnings } from "@/server/setup-check";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const problems = setupProblems();
  if (problems.length) return <SetupNeeded problems={problems} warnings={setupWarnings()} />;
  if (await getCurrentUser()) redirect("/today");
  if (await getPortalUser()) redirect("/portal");
  const { next } = await searchParams;
  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_minmax(420px,40%)]">
      <section className="relative hidden overflow-hidden bg-[#0E1726] p-10 text-[#E6EAF0] lg:flex lg:flex-col">
        <div className="flex items-center gap-3">
          <Logo className="size-9" />
          <div className="leading-tight">
            <p className="font-semibold">Sumesh ERP</p>
            <p className="text-xs text-[#95A1B4]">Sumesh Petroleum Pvt Ltd · Vadodara</p>
          </div>
        </div>
        <div className="mt-auto max-w-lg">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#E8A317]">Control room</p>
          <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight">Make, serve and rent oil filtration plants from one calm screen.</h1>
          <p className="mt-3 text-sm text-[#95A1B4]">Enter once and it fills everywhere. Every document stays linked, from lead to receipt.</p>
          <div className="mt-8 flex flex-wrap items-center gap-1 font-mono text-[11px]">
            {["LEAD-0012", "QTN-0045", "PI-0031", "SO-0028", "WO-0019", "TI-0102", "RCPT-0088"].map((d, i) => (
              <span key={d} className="flex items-center gap-1">
                {i > 0 && <span className="text-[#6B788D]">→</span>}
                <span className={i === 3 ? "rounded border border-[#E8A317] bg-[#3A2C10] px-1.5 py-0.5 text-[#F2BD4B]" : "rounded border border-[#243350] px-1.5 py-0.5 text-[#95A1B4]"}>{d}</span>
              </span>
            ))}
          </div>
        </div>
        <svg className="pointer-events-none absolute -right-24 -top-24 size-[420px] opacity-[0.07]" viewBox="0 0 100 100" aria-hidden>
          {[45, 38, 31, 24, 17].map((r) => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#E8A317" strokeWidth="0.6" />)}
        </svg>
      </section>
      <section className="relative flex items-center justify-center p-6">
        <ThemeToggle className="absolute right-6 top-6" />
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo />
            <p className="font-semibold">Sumesh ERP</p>
          </div>
          <h2 className="text-xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-1 text-sm text-muted">Use the account your administrator created for you.</p>
          <LoginForm next={next} />
        </div>
      </section>
    </main>
  );
}

/** Shown instead of a bare "Application error" when the server is not configured yet. Variable names only, never values. */
function SetupNeeded({ problems, warnings }: { problems: { name: string; fix: string }[]; warnings: { name: string; fix: string }[] }) {
  return (
    <main className="grid min-h-screen place-items-center bg-background p-6">
      <div className="w-full max-w-xl rounded-lg border border-border bg-surface p-6 shadow-sm" data-testid="setup-needed">
        <div className="flex items-center gap-3">
          <Logo className="size-8" />
          <div>
            <h1 className="text-lg font-semibold">Server set-up is not finished</h1>
            <p className="text-sm text-muted">Sign-in is switched off until these environment variables are set.</p>
          </div>
        </div>
        <ul className="mt-5 space-y-2">
          {problems.map((p) => (
            <li key={p.name} className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-sm">
              <span className="font-mono font-semibold">{p.name}</span>
              <span className="block text-muted">{p.fix}</span>
            </li>
          ))}
          {warnings.map((p) => (
            <li key={p.name} className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
              <span className="font-mono font-semibold">{p.name}</span> <span className="text-xs text-subtle">(recommended)</span>
              <span className="block text-muted">{p.fix}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-muted">
          On Vercel: <b>Project → Settings → Environment Variables</b>, add them for Production, then <b>Deployments → Redeploy</b>. The steps are in <span className="font-mono">docs/DEPLOY-VERCEL.md</span>.
        </p>
      </div>
    </main>
  );
}
