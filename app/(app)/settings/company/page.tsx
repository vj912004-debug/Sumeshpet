import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { CompanyForm } from "./company-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/split-view";
import { Badge } from "@/components/ui/badge";
import { DocNo } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Company & branches" };

export default async function CompanyPage() {
  const me = await requirePagePermission("settings.company", "view");
  const company = await prisma.company.findUniqueOrThrow({
    where: { id: me.companyId },
    include: { branches: { orderBy: [{ isHeadOffice: "desc" }, { name: "asc" }] }, bankAccounts: true, financialYears: { orderBy: { startDate: "desc" } } },
  });
  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader title="Company & branches" description="Legal details printed on every document header, e-invoice and e-way bill." />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader><CardTitle>Legal entity</CardTitle></CardHeader>
          <CardContent>
            <CompanyForm
              canEdit={can(me.permissions, "settings.company", "edit")}
              initial={{
                legalName: company.legalName, tradeName: company.tradeName ?? "", gstin: company.gstin, pan: company.pan, stateCode: company.stateCode,
                addressLine1: company.addressLine1, addressLine2: company.addressLine2 ?? "", city: company.city, state: company.state, pincode: company.pincode,
                phone: company.phone ?? "", email: company.email ?? "", website: company.website ?? "",
              }}
            />
          </CardContent>
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Branches</CardTitle></CardHeader>
            <ul>
              {company.branches.map((b) => (
                <li key={b.id} className="border-b border-border px-4 py-3 last:border-0">
                  <div className="flex items-center gap-2">
                    <DocNo className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">{b.code}</DocNo>
                    <span className="text-sm font-medium">{b.name}</span>
                    {b.isHeadOffice && <Badge tone="ink" className="ml-auto">HO</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted">{b.city}, {b.state} · {b.pincode}</p>
                  {b.gstin && <DocNo className="text-xs text-subtle">{b.gstin}</DocNo>}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader><CardTitle>Bank accounts</CardTitle></CardHeader>
            <ul>
              {company.bankAccounts.map((a) => (
                <li key={a.id} className="border-b border-border px-4 py-3 text-sm last:border-0">
                  <div className="flex items-center gap-2"><span className="font-medium">{a.bankName}</span>{a.isDefault && <Badge tone="success" className="ml-auto">Default</Badge>}</div>
                  <DocNo className="text-xs text-muted">A/c {a.accountNumber} · {a.ifsc}</DocNo>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader><CardTitle>Financial years</CardTitle></CardHeader>
            <ul>
              {company.financialYears.map((f) => (
                <li key={f.id} className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm last:border-0">
                  <DocNo className="font-semibold">FY {f.code}</DocNo>
                  <span className="font-mono text-xs text-muted">{formatDate(f.startDate)} → {formatDate(f.endDate)}</span>
                  {f.isCurrent && <Badge tone="attention" className="ml-auto">Current</Badge>}
                  {f.isClosed && <Badge className="ml-auto">Closed</Badge>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
