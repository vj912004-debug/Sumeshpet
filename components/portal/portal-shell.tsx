"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FileText, Home, LogOut, ShieldCheck, Truck, UserRound, Wrench } from "lucide-react";
import { Logo } from "@/components/shell/rail";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/portal", label: "Home", icon: Home },
  { href: "/portal/documents", label: "Quotes & invoices", icon: FileText },
  { href: "/portal/rentals", label: "Rentals", icon: Truck },
  { href: "/portal/service", label: "Service", icon: Wrench },
  { href: "/portal/certificates", label: "Certificates", icon: ShieldCheck },
  { href: "/portal/account", label: "Account", icon: UserRound },
];

export function PortalShell({ userName, customerName, company, children }: { userName: string; customerName: string; company: { name: string; phone: string | null; email: string | null }; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Logo className="size-8" />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold">{customerName}</p>
            <p className="truncate text-xs text-muted">Customer portal · {company.name}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-muted sm:inline">{userName}</span>
            <ThemeToggle />
            <Button size="sm" variant="ghost" onClick={async () => { await signOut(); router.push("/login"); router.refresh(); }}><LogOut /> Sign out</Button>
          </div>
        </div>
        <nav aria-label="Portal" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {NAV.map((n) => {
            const active = n.href === "/portal" ? pathname === "/portal" : pathname.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                className={cn("flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm", active ? "border-accent font-medium" : "border-transparent text-muted hover:text-foreground")}>
                <n.icon className="size-4" aria-hidden />{n.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs text-muted">
        Questions? {company.phone && <>Call <a className="underline" href={`tel:${company.phone}`}>{company.phone}</a></>}{company.phone && company.email && " or "}{company.email && <>write to <a className="underline" href={`mailto:${company.email}`}>{company.email}</a></>}.
      </footer>
    </div>
  );
}
