import { prisma } from "../db";
import { isoDate } from "@/lib/dates";
import { tallyParent, tallyXml, type TallyLedger, type TallyVoucher } from "@/lib/tally";

/** Posted vouchers in a range as Tally masters + vouchers. Parties become their own ledgers under Sundry Debtors / Creditors. */
export async function tallyExportData(companyId: string, from: string, to: string, types: string[] = []) {
  const [company, entries] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { legalName: true } }),
    prisma.journalEntry.findMany({
      where: { companyId, status: "POSTED", date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) }, ...(types.length ? { voucherType: { in: types } } : {}) },
      include: { lines: { include: { account: { select: { name: true, kind: true, group: true } } }, orderBy: { lineNo: "asc" } } },
      orderBy: [{ date: "asc" }, { docNo: "asc" }],
    }),
  ]);
  const ledgers: TallyLedger[] = [];
  const vouchers: TallyVoucher[] = entries.map((e) => {
    let party: string | null = null;
    const lines = e.lines.map((l) => {
      const isParty = l.partyType === "CUSTOMER" || l.partyType === "VENDOR" ? (l.partyType as "CUSTOMER" | "VENDOR") : undefined;
      const name = isParty && l.partyName ? l.partyName : l.account.name;
      if (isParty && l.partyName) party = l.partyName;
      ledgers.push({ name, parent: tallyParent({ kind: l.account.kind, group: l.account.group, isParty }) });
      return { ledger: name, debit: l.debit.toString(), credit: l.credit.toString() };
    });
    return { type: e.voucherType, date: isoDate(e.date), number: e.refNo && e.refNo !== "Opening" ? e.refNo : e.docNo, reference: e.docNo, party, narration: e.narration, entries: lines };
  });
  return { xml: tallyXml(company.legalName, ledgers, vouchers), count: vouchers.length };
}
