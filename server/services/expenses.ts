import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { expenseSchema, type ExpenseInput } from "@/lib/schemas/serve";
import { notifyRole, notifyUser, clearNotifications } from "./notify";
import { BusinessError, emptyToNull, type ServiceCtx } from "./types";

export const EXPENSE_STATUS_LABEL: Record<string, string> = { SUBMITTED: "Submitted", APPROVED: "Approved", REJECTED: "Rejected", PAID: "Paid" };

export async function submitExpense(ctx: ServiceCtx, input: ExpenseInput) {
  const d = expenseSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const tech = await tx.technician.findFirst({ where: { id: d.technicianId, companyId: ctx.companyId } });
    if (!tech) throw new BusinessError("Technician not found.");
    const visit = d.visitId ? await tx.serviceVisit.findFirst({ where: { id: d.visitId, companyId: ctx.companyId } }) : null;
    const total = d.lines.reduce((s, l) => s.add(l.amount), new Decimal(0));
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "EXP", fyId: ctx.fyId }, tx);
    const claim = await tx.expenseClaim.create({ data: { companyId: ctx.companyId, fyId: ctx.fyId, docNo, claimDate: new Date(`${d.claimDate}T00:00:00Z`), technicianId: tech.id, visitId: visit?.id ?? null, callId: visit?.callId ?? null, total: total.toFixed(2), note: emptyToNull(d.note), createdById: ctx.user?.id, lines: { create: d.lines } } });
    await notifyRole(tx, ctx.companyId, "service_manager", { title: `Expense claim ${docNo}`, body: `${tech.name} · ₹${total.toFixed(2)}`, href: "/serve/expenses", entity: "ExpenseClaim", entityId: claim.id, kind: "attention" });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "ExpenseClaim", entityId: claim.id, label: `Expense claim ${docNo}`, after: { technician: tech.name, total: total.toFixed(2) } }, tx);
    return claim;
  });
}

export async function decideExpense(ctx: ServiceCtx, id: string, decision: "APPROVED" | "REJECTED" | "PAID", comment?: string) {
  return prisma.$transaction(async (tx) => {
    const c = await tx.expenseClaim.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!c) throw new BusinessError("Expense claim not found.");
    const allowed: Record<string, string[]> = { SUBMITTED: ["APPROVED", "REJECTED"], APPROVED: ["PAID", "REJECTED"] };
    if (!allowed[c.status]?.includes(decision)) throw new BusinessError(`A ${c.status.toLowerCase()} claim cannot be marked ${decision.toLowerCase()}.`);
    if (decision === "REJECTED" && !comment?.trim()) throw new BusinessError("Say why the claim is rejected.");
    await tx.expenseClaim.update({ where: { id }, data: { status: decision, decidedByName: ctx.user?.name, decidedAt: new Date(), comment: emptyToNull(comment ?? "") ?? c.comment } });
    await clearNotifications(tx, id);
    const tech = await tx.technician.findUnique({ where: { id: c.technicianId } });
    if (tech?.userId) await notifyUser(tx, ctx.companyId, tech.userId, { title: `Expense claim ${c.docNo} ${decision.toLowerCase()}`, body: comment || `₹${c.total.toString()}`, href: "/tech", kind: "info" });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: decision === "REJECTED" ? "reject" : decision === "APPROVED" ? "approve" : "status", entity: "ExpenseClaim", entityId: id, label: `Expense claim ${c.docNo}`, before: { status: c.status }, after: { status: decision, comment } }, tx);
  });
}
