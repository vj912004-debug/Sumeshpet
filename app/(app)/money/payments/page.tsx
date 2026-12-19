import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { bankAccounts, payables, paymentsList } from "@/server/queries/money";
import { can } from "@/lib/permissions";
import { CashView } from "@/components/money/cash-view";

export const metadata: Metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("money.payment", "view");
  const sp = await searchParams;
  const [rows, ap, banks, vendors] = await Promise.all([
    paymentsList(me.companyId), payables(me.companyId), bankAccounts(me.companyId),
    prisma.vendor.findMany({ where: { companyId: me.companyId, isActive: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <CashView mode="payment" banks={banks} parties={vendors}
      rows={rows.map((r) => ({ id: r.id, docNo: r.docNo, date: r.date, partyId: r.vendorId, partyName: r.vendorName, amount: r.amount, tdsAmount: "0", mode: r.mode, reference: r.reference, notes: r.notes, status: r.status, bank: r.bank, cancelledReason: r.cancelledReason, unallocated: "0", allocations: r.allocations.map((a) => ({ docId: a.billId, docNo: a.billNo, amount: a.amount, extra: a.vendorInvoiceNo })) }))}
      openDocs={ap.bills.map((b) => ({ id: b.id, docNo: b.docNo, ref: b.vendorInvoiceNo, date: b.docDate, dueDate: b.dueDate, partyId: b.vendorId, balance: b.balance, daysOverdue: b.daysOverdue }))}
      perms={{ create: can(me.permissions, "money.payment", "create"), cancel: can(me.permissions, "money.payment", "cancel") }}
      prefill={{ open: sp.new === "1", partyId: sp.vendor ?? null, docId: sp.bill ?? null }} />
  );
}
