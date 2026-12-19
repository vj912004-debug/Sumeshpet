import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { bankAccounts, receiptsList, receivables } from "@/server/queries/money";
import { can } from "@/lib/permissions";
import { CashView } from "@/components/money/cash-view";

export const metadata: Metadata = { title: "Receipts" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("money.receipt", "view");
  const sp = await searchParams;
  const [rows, ar, banks, customers] = await Promise.all([
    receiptsList(me.companyId), receivables(me.companyId), bankAccounts(me.companyId),
    prisma.customer.findMany({ where: { companyId: me.companyId, isActive: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <CashView mode="receipt" banks={banks} parties={customers}
      rows={rows.map((r) => ({ id: r.id, docNo: r.docNo, date: r.date, partyId: r.customerId, partyName: r.customerName, amount: r.amount, tdsAmount: r.tdsAmount, mode: r.mode, reference: r.reference, notes: r.notes, status: r.status, bank: r.bank, cancelledReason: r.cancelledReason, unallocated: r.unallocated, allocations: r.allocations.map((a) => ({ docId: a.invoiceId, docNo: a.invoiceNo, amount: a.amount })) }))}
      openDocs={ar.invoices.map((i) => ({ id: i.id, docNo: i.docNo, date: i.docDate, dueDate: i.dueDate, partyId: i.customerId, balance: i.balance, daysOverdue: i.daysOverdue }))}
      perms={{ create: can(me.permissions, "money.receipt", "create"), cancel: can(me.permissions, "money.receipt", "cancel") }}
      prefill={{ open: sp.new === "1", partyId: sp.customer ?? null, docId: sp.invoice ?? null }} />
  );
}
