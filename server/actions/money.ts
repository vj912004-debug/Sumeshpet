"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission, requireUser } from "../session";
import { createReceipt, cancelReceipt, createVendorPayment, cancelVendorPayment, createJournal, cancelJournal, type ReceiptInput, type PaymentInput, type JournalInput } from "../services/accounts";
import { importStatement, confirmMatch, unmatch, ignoreLine, rematch, receiptFromLine } from "../services/bank";
import { updateDispatch, generateIrn, generateEwb, cancelEwb, recordCommissioning, createCreditNote, type DispatchInput, type CreditNoteInput } from "../services/dispatch";
import { BusinessError } from "../services/types";
import { readRawRows } from "../import-file";
import { docModule } from "@/lib/config";
import { run, serviceCtx, type ActionResult } from "./_util";

const tx = <T,>(fn: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn, { timeout: 30000 });
function refresh(...extra: string[]) { for (const p of ["/money/invoices", "/money/receipts", "/money/payments", "/money/ledgers", "/money/bank", "/money/ageing", "/money/gst", "/money/credit-notes", "/buy/bills", "/today", ...extra]) revalidatePath(p); }

// ── Receipts & payments ──────────────────────────────────────

export async function createReceiptAction(input: ReceiptInput): Promise<ActionResult<{ id: string; docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("money.receipt", "create");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => createReceipt(ctx, input, t));
    refresh();
    return { id: r.id, docNo: r.docNo };
  });
}
export async function cancelReceiptAction(id: string, reason: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("money.receipt", "cancel");
    const ctx = await serviceCtx(user);
    await tx((t) => cancelReceipt(ctx, id, reason, t));
    refresh();
    return undefined;
  });
}
export async function createPaymentAction(input: PaymentInput): Promise<ActionResult<{ id: string; docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("money.payment", "create");
    const ctx = await serviceCtx(user);
    const p = await tx((t) => createVendorPayment(ctx, input, t));
    refresh();
    return { id: p.id, docNo: p.docNo };
  });
}
export async function cancelPaymentAction(id: string, reason: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("money.payment", "cancel");
    const ctx = await serviceCtx(user);
    await tx((t) => cancelVendorPayment(ctx, id, reason, t));
    refresh();
    return undefined;
  });
}
export async function createJournalAction(input: JournalInput): Promise<ActionResult<{ id: string; docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("money.ledger", "create");
    const ctx = await serviceCtx(user);
    const j = await tx((t) => createJournal(ctx, input, t));
    refresh();
    return { id: j.id, docNo: j.docNo };
  });
}
export async function cancelJournalAction(id: string, reason: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("money.ledger", "cancel");
    const ctx = await serviceCtx(user);
    await tx((t) => cancelJournal(ctx, id, reason, t));
    refresh();
    return undefined;
  });
}

// ── Bank reconciliation ──────────────────────────────────────

export async function importStatementAction(input: { accountId: string; fileName: string; rows: unknown[][] }): Promise<ActionResult<{ id: string; lines: number; suggested: number; duplicates: number }>> {
  return run(async () => {
    const user = await requirePermission("money.bank", "create");
    if (input.rows.length > 5000) throw new BusinessError("The statement has more than 5,000 rows. Split it by month.");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => importStatement(ctx, input, t));
    refresh();
    return r;
  });
}
/** Upload of an .xlsx / .csv bank statement (file read on the server). */
export async function importStatementFileAction(form: FormData): Promise<ActionResult<{ id: string; lines: number; suggested: number; duplicates: number }>> {
  return run(async () => {
    const user = await requirePermission("money.bank", "create");
    const file = form.get("file");
    const accountId = String(form.get("accountId") ?? "");
    if (!(file instanceof File) || !file.size) throw new BusinessError("Choose a statement file.");
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new BusinessError("Upload the statement as .xlsx or .csv.");
    if (file.size > 5 * 1024 * 1024) throw new BusinessError("The file is larger than 5 MB.");
    const rows = await readRawRows(file.name, Buffer.from(await file.arrayBuffer()));
    if (rows.length > 5050) throw new BusinessError("The statement has more than 5,000 rows. Split it by month.");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => importStatement(ctx, { accountId, fileName: file.name, rows }, t));
    refresh();
    return r;
  });
}
export async function bankLineAction(lineId: string, action: "confirm" | "unmatch" | "ignore", journalLineId?: string | null): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("money.bank", "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => (action === "confirm" ? confirmMatch(ctx, lineId, journalLineId ?? null, t) : action === "unmatch" ? unmatch(ctx, lineId, t) : ignoreLine(ctx, lineId, t)));
    revalidatePath("/money/bank");
    return undefined;
  });
}
export async function confirmAllSuggestedAction(statementId: string): Promise<ActionResult<{ confirmed: number }>> {
  return run(async () => {
    const user = await requirePermission("money.bank", "edit");
    const ctx = await serviceCtx(user);
    const lines = await prisma.bankStatementLine.findMany({ where: { statementId, status: "SUGGESTED", statement: { companyId: ctx.companyId } } });
    await tx(async (t) => { for (const l of lines) await confirmMatch(ctx, l.id, l.journalLineId, t); });
    revalidatePath("/money/bank");
    return { confirmed: lines.length };
  });
}
export async function rematchAction(statementId: string): Promise<ActionResult<{ suggested: number }>> {
  return run(async () => {
    const user = await requirePermission("money.bank", "edit");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => rematch(ctx, statementId, t));
    revalidatePath("/money/bank");
    return r;
  });
}
export async function receiptFromLineAction(lineId: string, customerId: string | null): Promise<ActionResult<{ docNo: string }>> {
  return run(async () => {
    await requirePermission("money.bank", "edit");
    const user = await requirePermission("money.receipt", "create");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => receiptFromLine(ctx, lineId, customerId, t));
    refresh();
    return { docNo: r.docNo };
  });
}

// ── Dispatch, e-invoice, credit notes ────────────────────────

async function invoiceGuard(id: string, action: "edit" | "create" | "approve") {
  const me = await requireUser();
  const d = await prisma.salesDoc.findFirst({ where: { id, companyId: me.companyId }, select: { docType: true, kind: true } });
  if (!d) throw new BusinessError("Invoice not found.");
  return requirePermission(docModule(d.docType, d.kind), action);
}

export async function updateDispatchAction(id: string, input: DispatchInput): Promise<ActionResult> {
  return run(async () => {
    const user = await invoiceGuard(id, "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => updateDispatch(ctx, id, input, t));
    revalidatePath(`/money/invoices/${id}`);
    return undefined;
  });
}
export async function generateIrnAction(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await invoiceGuard(id, "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => generateIrn(t, ctx, id));
    refresh(`/money/invoices/${id}`);
    return undefined;
  });
}
export async function generateEwbAction(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await invoiceGuard(id, "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => generateEwb(ctx, id, t));
    revalidatePath(`/money/invoices/${id}`);
    return undefined;
  });
}
export async function cancelEwbAction(id: string, reason: string): Promise<ActionResult> {
  return run(async () => {
    const user = await invoiceGuard(id, "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => cancelEwb(ctx, id, reason, t));
    revalidatePath(`/money/invoices/${id}`);
    return undefined;
  });
}
export async function recordCommissioningAction(id: string, input: { date: string; by: string; notes?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await invoiceGuard(id, "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => recordCommissioning(ctx, id, input, t));
    revalidatePath(`/money/invoices/${id}`);
    return undefined;
  });
}
export async function createCreditNoteAction(input: CreditNoteInput): Promise<ActionResult<{ id: string; docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("money.invoice", "approve");
    const ctx = await serviceCtx(user);
    const cn = await tx((t) => createCreditNote(ctx, input, t));
    refresh(`/money/invoices/${input.invoiceId}`);
    return { id: cn.id, docNo: cn.docNo };
  });
}
