import Decimal from "decimal.js";

/**
 * Tally Prime / ERP 9 XML export (pure). Produces an "Import Data" envelope with
 * ledger masters and vouchers that Tally imports via Gateway → Import → Data.
 * Tally sign convention: debit amounts are negative with ISDEEMEDPOSITIVE=Yes,
 * credits positive with ISDEEMEDPOSITIVE=No.
 */

export type TallyLedger = { name: string; parent: string };
export type TallyEntry = { ledger: string; debit: Decimal.Value; credit: Decimal.Value };
export type TallyVoucher = { type: string; date: string; number: string; party?: string | null; narration?: string | null; reference?: string | null; entries: TallyEntry[] };

/** Our account kinds and groups → Tally's reserved groups. */
export function tallyParent(a: { kind?: string | null; group: string; isParty?: "CUSTOMER" | "VENDOR" }): string {
  if (a.isParty === "CUSTOMER") return "Sundry Debtors";
  if (a.isParty === "VENDOR") return "Sundry Creditors";
  const k = a.kind ?? "";
  if (k === "CASH") return "Cash-in-Hand";
  if (k === "BANK") return "Bank Accounts";
  if (k === "DEBTORS") return "Sundry Debtors";
  if (k === "CREDITORS") return "Sundry Creditors";
  if (/^(CGST|SGST|IGST)_/.test(k) || /TDS|PF_PAYABLE|ESI_PAYABLE|PT_PAYABLE/.test(k)) return "Duties & Taxes";
  if (k === "STOCK") return "Stock-in-Hand";
  if (k.startsWith("SALES_")) return "Sales Accounts";
  if (k === "PURCHASE") return "Purchase Accounts";
  if (k === "JOB_WORK" || k === "FREIGHT") return "Direct Expenses";
  if (k === "FLEET") return "Fixed Assets";
  if (k === "DEPOSITS_HELD" || k === "ADVANCES" || k === "SALARY_PAYABLE") return "Current Liabilities";
  if (k === "OPENING") return "Capital Account";
  switch (a.group) {
    case "ASSET": return "Current Assets";
    case "LIABILITY": return "Current Liabilities";
    case "EQUITY": return "Capital Account";
    case "INCOME": return "Indirect Incomes";
    default: return "Indirect Expenses";
  }
}

export const TALLY_VOUCHER_TYPE: Record<string, string> = {
  SALES: "Sales", CREDIT_NOTE: "Credit Note", PURCHASE: "Purchase", RECEIPT: "Receipt", PAYMENT: "Payment",
  JOURNAL: "Journal", CONTRA: "Contra", OPENING: "Journal", PAYROLL: "Journal",
};

export function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
    // control characters are not allowed in XML 1.0
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

const tallyDate = (iso: string) => iso.slice(0, 10).replace(/-/g, "");

function ledgerXml(l: TallyLedger): string {
  const n = xmlEscape(l.name);
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${n}" ACTION="Create"><NAME.LIST><NAME>${n}</NAME></NAME.LIST><PARENT>${xmlEscape(l.parent)}</PARENT><ISBILLWISEON>${/Sundry/.test(l.parent) ? "Yes" : "No"}</ISBILLWISEON></LEDGER></TALLYMESSAGE>`;
}

function voucherXml(v: TallyVoucher): string {
  const type = xmlEscape(TALLY_VOUCHER_TYPE[v.type] ?? "Journal");
  let sum = new Decimal(0);
  const entries = v.entries.filter((e) => !new Decimal(e.debit).eq(0) || !new Decimal(e.credit).eq(0)).map((e) => {
    const dr = new Decimal(e.debit), cr = new Decimal(e.credit);
    const amt = cr.sub(dr); // Tally: debit negative
    sum = sum.add(amt);
    return `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEscape(e.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amt.lt(0) ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amt.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
  });
  if (!sum.eq(0)) throw new Error(`Voucher ${v.number} does not balance (difference ${sum.toFixed(2)}).`);
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${type}" ACTION="Create"><DATE>${tallyDate(v.date)}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xmlEscape(v.number)}</VOUCHERNUMBER>${v.reference ? `<REFERENCE>${xmlEscape(v.reference)}</REFERENCE>` : ""}${v.party ? `<PARTYLEDGERNAME>${xmlEscape(v.party)}</PARTYLEDGERNAME>` : ""}<NARRATION>${xmlEscape(v.narration ?? "")}</NARRATION>${entries.join("")}</VOUCHER></TALLYMESSAGE>`;
}

/** Full import envelope. Ledgers first so vouchers can refer to them. */
export function tallyXml(company: string, ledgers: TallyLedger[], vouchers: TallyVoucher[]): string {
  const seen = new Set<string>();
  const uniq = ledgers.filter((l) => (seen.has(l.name) ? false : (seen.add(l.name), true)));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${xmlEscape(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>${uniq.map(ledgerXml).join("")}${vouchers.map(voucherXml).join("")}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}
