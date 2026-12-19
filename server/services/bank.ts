import Decimal from "decimal.js";
import { writeAudit } from "../audit";
import { parseStatement, autoMatch, guessParty, type StatementRow, type BookEntry } from "@/lib/bank-reco";
import { isoDate } from "@/lib/dates";
import { createReceipt } from "./accounts";
import { BusinessError, type ServiceCtx, type Tx } from "./types";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());

/** Unreconciled book entries on a bank ledger, as the matcher sees them. */
async function openBookEntries(tx: Tx, companyId: string, accountId: string, from: Date, to: Date): Promise<BookEntry[]> {
  const lines = await tx.journalLine.findMany({
    where: { accountId, bankLineId: null, entry: { companyId, status: "POSTED", date: { gte: new Date(from.getTime() - 15 * 86400000), lte: new Date(to.getTime() + 15 * 86400000) } } },
    include: { entry: { select: { date: true, refNo: true, narration: true } } },
  });
  return lines.map((l) => ({ id: l.id, date: isoDate(l.entry.date), amount: D(l.debit).gt(0) ? D(l.debit).toFixed(2) : D(l.credit).toFixed(2), direction: D(l.debit).gt(0) ? "IN" : "OUT", docNo: l.entry.refNo, reference: l.entry.narration?.match(/· ([A-Z0-9/-]{6,})$/)?.[1] ?? null, party: l.partyName ?? l.entry.narration }));
}

/** Upload a statement (rows from CSV/XLSX), store its lines and suggest matches with the books. */
export async function importStatement(ctx: ServiceCtx, input: { accountId: string; fileName: string; rows: unknown[][] }, tx: Tx) {
  const acc = await tx.ledgerAccount.findFirst({ where: { id: input.accountId, companyId: ctx.companyId, kind: "BANK" } });
  if (!acc) throw new BusinessError("Pick the bank account.", { fieldErrors: { accountId: "Required" } });
  const parsed = parseStatement(input.rows);
  if (parsed.error) throw new BusinessError(parsed.error);
  if (!parsed.rows.length) throw new BusinessError("No transactions found in the file.");
  const dates = parsed.rows.map((r) => r.date).sort();
  const from = new Date(`${dates[0]}T00:00:00Z`), to = new Date(`${dates.at(-1)}T00:00:00Z`);
  // the same bank line imported twice is skipped
  const existing = await tx.bankStatementLine.findMany({ where: { statement: { accountId: acc.id }, date: { gte: from, lte: to } }, select: { date: true, debit: true, credit: true, description: true } });
  const key = (d: string, dr: string, cr: string, desc: string) => `${d}|${D(dr).toFixed(2)}|${D(cr).toFixed(2)}|${desc.trim().toLowerCase()}`;
  const seen = new Set(existing.map((e) => key(isoDate(e.date), e.debit.toString(), e.credit.toString(), e.description)));
  const rows: StatementRow[] = parsed.rows.filter((r) => !seen.has(key(r.date, r.debit, r.credit, r.description)));
  if (!rows.length) throw new BusinessError("Every transaction in this file is already imported.");
  const entries = await openBookEntries(tx, ctx.companyId, acc.id, from, to);
  const suggestions = autoMatch(rows, entries);
  const st = await tx.bankStatement.create({
    data: {
      companyId: ctx.companyId, createdById: ctx.user?.id, accountId: acc.id, fileName: input.fileName, fromDate: from, toDate: to,
      openingBalance: null, closingBalance: rows.at(-1)?.balance ?? null,
      lines: { create: rows.map((r, i) => { const s = suggestions.find((x) => x.lineIndex === i); return { lineNo: i + 1, date: new Date(`${r.date}T00:00:00Z`), description: r.description, reference: r.reference, debit: r.debit, credit: r.credit, balance: r.balance, status: s ? "SUGGESTED" : "UNMATCHED", journalLineId: s?.entryId ?? null, score: s?.score ?? null }; }) },
    },
  });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "import", entity: "BankStatement", entityId: st.id, label: `Statement ${input.fileName}`, after: { lines: rows.length, suggested: suggestions.length, skippedDuplicates: parsed.rows.length - rows.length, skippedRows: parsed.skipped } }, tx);
  return { id: st.id, lines: rows.length, suggested: suggestions.length, duplicates: parsed.rows.length - rows.length };
}

/** Confirm a match (a suggestion, or a book line the user picked). Debit on the statement = money out. */
export async function confirmMatch(ctx: ServiceCtx, lineId: string, journalLineId: string | null, tx: Tx) {
  const line = await tx.bankStatementLine.findFirst({ where: { id: lineId, statement: { companyId: ctx.companyId } }, include: { statement: true } });
  if (!line) throw new BusinessError("Statement line not found.");
  if (line.status === "MATCHED") throw new BusinessError("Already matched.");
  const jlId = journalLineId ?? line.journalLineId;
  if (!jlId) throw new BusinessError("Pick the book entry to match.");
  const jl = await tx.journalLine.findFirst({ where: { id: jlId, accountId: line.statement.accountId, entry: { companyId: ctx.companyId, status: "POSTED" } } });
  if (!jl) throw new BusinessError("That entry is not on this bank account.");
  if (jl.bankLineId && jl.bankLineId !== line.id) throw new BusinessError("That entry is already matched with another statement line.");
  const inflow = D(line.credit).gt(0);
  const amt = inflow ? D(line.credit) : D(line.debit);
  const bookAmt = inflow ? D(jl.debit) : D(jl.credit);
  if (!amt.eq(bookAmt)) throw new BusinessError(`Amounts differ: statement ₹${amt.toFixed(2)}, books ₹${bookAmt.toFixed(2)} ${inflow ? "received" : "paid"}.`);
  // a suggestion pointing to this journal line elsewhere is released
  await tx.bankStatementLine.updateMany({ where: { journalLineId: jl.id, id: { not: line.id }, status: "SUGGESTED" }, data: { status: "UNMATCHED", journalLineId: null, score: null } });
  await tx.bankStatementLine.update({ where: { id: line.id }, data: { status: "MATCHED", journalLineId: jl.id, matchedAt: new Date(), matchedByName: ctx.user?.name } });
  await tx.journalLine.update({ where: { id: jl.id }, data: { bankLineId: line.id } });
}

export async function unmatch(ctx: ServiceCtx, lineId: string, tx: Tx) {
  const line = await tx.bankStatementLine.findFirst({ where: { id: lineId, statement: { companyId: ctx.companyId } } });
  if (!line) throw new BusinessError("Statement line not found.");
  if (line.journalLineId) await tx.journalLine.updateMany({ where: { id: line.journalLineId, bankLineId: line.id }, data: { bankLineId: null } });
  await tx.bankStatementLine.update({ where: { id: line.id }, data: { status: "UNMATCHED", journalLineId: null, score: null, matchedAt: null, matchedByName: null } });
}

export async function ignoreLine(ctx: ServiceCtx, lineId: string, tx: Tx) {
  const line = await tx.bankStatementLine.findFirst({ where: { id: lineId, statement: { companyId: ctx.companyId } } });
  if (!line) throw new BusinessError("Statement line not found.");
  if (line.status === "MATCHED") throw new BusinessError("Un-match the line first.");
  await tx.bankStatementLine.update({ where: { id: line.id }, data: { status: "IGNORED", journalLineId: null } });
}

/** Re-run matching for the unmatched lines of a statement (after new receipts or payments). */
export async function rematch(ctx: ServiceCtx, statementId: string, tx: Tx) {
  const st = await tx.bankStatement.findFirst({ where: { id: statementId, companyId: ctx.companyId }, include: { lines: { where: { status: { in: ["UNMATCHED", "SUGGESTED"] } } } } });
  if (!st) throw new BusinessError("Statement not found.");
  const rows: StatementRow[] = st.lines.map((l) => ({ date: isoDate(l.date), description: l.description, reference: l.reference, debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), balance: null }));
  const entries = await openBookEntries(tx, ctx.companyId, st.accountId, st.fromDate, st.toDate);
  const s = autoMatch(rows, entries);
  for (const [i, l] of st.lines.entries()) {
    const m = s.find((x) => x.lineIndex === i);
    await tx.bankStatementLine.update({ where: { id: l.id }, data: m ? { status: "SUGGESTED", journalLineId: m.entryId, score: m.score } : { status: "UNMATCHED", journalLineId: null, score: null } });
  }
  return { suggested: s.length };
}

/** A credit on the statement with no receipt in the books: record the receipt from it and match. */
export async function receiptFromLine(ctx: ServiceCtx, lineId: string, customerId: string | null, tx: Tx) {
  const line = await tx.bankStatementLine.findFirst({ where: { id: lineId, statement: { companyId: ctx.companyId } }, include: { statement: true } });
  if (!line) throw new BusinessError("Statement line not found.");
  if (line.status === "MATCHED") throw new BusinessError("Already matched.");
  if (!D(line.credit).gt(0)) throw new BusinessError("Only money received can become a receipt.");
  let cid = customerId;
  if (!cid) {
    const customers = await tx.customer.findMany({ where: { companyId: ctx.companyId, isActive: true }, select: { id: true, name: true } });
    cid = guessParty(line.description, customers)?.id ?? null;
  }
  if (!cid) throw new BusinessError("Pick the customer who paid.", { fieldErrors: { customerId: "Required" } });
  const mode = /UPI/i.test(line.description) ? "UPI" : /RTGS/i.test(line.description) ? "RTGS" : /IMPS/i.test(line.description) ? "IMPS" : /CHQ|CHEQUE|CLG/i.test(line.description) ? "CHEQUE" : "NEFT";
  const r = await createReceipt(ctx, { customerId: cid, date: isoDate(line.date), amount: D(line.credit).toFixed(2), mode, bankAccountId: line.statement.accountId, reference: line.reference ?? line.description.slice(0, 60), notes: "From bank statement" }, tx);
  const jl = await tx.journalLine.findFirst({ where: { entryId: r.journalId!, accountId: line.statement.accountId } });
  if (jl) await confirmMatch(ctx, line.id, jl.id, tx);
  return r;
}
