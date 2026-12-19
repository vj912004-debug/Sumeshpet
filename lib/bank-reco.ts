import Decimal from "decimal.js";

/**
 * Bank reconciliation (pure): parse a statement (CSV rows from any Indian bank's
 * export) and suggest matches against bank-ledger entries. A match needs the
 * exact amount on the same side; date closeness and shared reference / party
 * words raise the score. Matching is one-to-one, best score first.
 */
export type StatementRow = { date: string; description: string; reference: string | null; debit: string; credit: string; balance: string | null };

const HEAD = {
  date: ["date", "txn date", "transaction date", "value date", "tran date", "posting date"],
  description: ["narration", "description", "particulars", "remarks", "transaction details", "details"],
  reference: ["chq/ref number", "ref no", "reference", "cheque no", "chq no", "ref no./cheque no.", "utr", "chq./ref.no."],
  debit: ["withdrawal", "withdrawal amt", "withdrawal amount", "debit", "debit amount", "dr", "withdrawals"],
  credit: ["deposit", "deposit amt", "deposit amount", "credit", "credit amount", "cr", "deposits"],
  balance: ["balance", "closing balance", "running balance", "balance amount"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9/ .]/g, " ").replace(/\s+/g, " ").trim().replace(/\.$/, "");
const num = (s: unknown) => {
  const t = String(s ?? "").replace(/[,₹\s]/g, "").replace(/(cr|dr)$/i, "");
  if (!t || t === "-") return "0.00";
  const d = new Decimal(t.startsWith("(") ? `-${t.replace(/[()]/g, "")}` : t);
  return d.abs().toFixed(2);
};

/** dd/mm/yyyy, dd-mm-yy, dd-Mon-yyyy, yyyy-mm-dd → yyyy-mm-dd. */
export function parseStatementDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!; return `${y}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`; }
  m = t.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2,4})$/);
  if (m) {
    const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2]!.toLowerCase()) + 1;
    if (!mon) return null;
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return `${y}-${String(mon).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  }
  return null;
}

/** Find the header row and map the columns; returns parsed rows and any skipped lines. */
export function parseStatement(rows: unknown[][]): { rows: StatementRow[]; skipped: number; error?: string } {
  // headers like "Withdrawal (Dr)" or "Amount (INR)": the bracketed part is ignored
  const find = (cells: string[], keys: string[]) => cells.findIndex((c) => keys.includes(norm(c)) || keys.includes(norm(c.replace(/\(.*?\)/g, ""))));
  let h = -1;
  let col = { date: -1, description: -1, reference: -1, debit: -1, credit: -1, balance: -1, amount: -1, type: -1 };
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = (rows[i] ?? []).map((c) => String(c ?? ""));
    const date = find(cells, HEAD.date);
    const desc = find(cells, HEAD.description);
    const debit = find(cells, HEAD.debit);
    const credit = find(cells, HEAD.credit);
    const amount = find(cells, ["amount", "transaction amount"]);
    if (date >= 0 && desc >= 0 && ((debit >= 0 && credit >= 0) || amount >= 0)) {
      h = i;
      col = { date, description: desc, reference: find(cells, HEAD.reference), debit, credit, balance: find(cells, HEAD.balance), amount, type: find(cells, ["dr/cr", "cr/dr", "type"]) };
      break;
    }
  }
  if (h < 0) return { rows: [], skipped: rows.length, error: "Could not find the header row (needs Date, Narration and Withdrawal/Deposit or Amount columns)." };
  const out: StatementRow[] = [];
  let skipped = 0;
  for (const r of rows.slice(h + 1)) {
    const cells = (r ?? []).map((c) => String(c ?? "").trim());
    const date = parseStatementDate(cells[col.date] ?? "");
    if (!date) { if (cells.some(Boolean)) skipped++; continue; }
    let debit = col.debit >= 0 ? num(cells[col.debit]) : "0.00";
    let credit = col.credit >= 0 ? num(cells[col.credit]) : "0.00";
    if (col.amount >= 0 && col.debit < 0) {
      const raw = cells[col.amount] ?? "";
      const t = col.type >= 0 ? (cells[col.type] ?? "").toLowerCase() : /dr$/i.test(raw) ? "dr" : raw.trim().startsWith("-") ? "dr" : "cr";
      const v = num(raw);
      if (t.startsWith("d")) debit = v; else credit = v;
    }
    if (debit === "0.00" && credit === "0.00") { skipped++; continue; }
    out.push({ date, description: cells[col.description] ?? "", reference: col.reference >= 0 ? cells[col.reference] || null : null, debit, credit, balance: col.balance >= 0 && cells[col.balance] ? num(cells[col.balance]) : null });
  }
  return { rows: out, skipped };
}

export type BookEntry = { id: string; date: string; amount: string; direction: "IN" | "OUT"; reference?: string | null; party?: string | null; docNo?: string | null };
export type MatchSuggestion = { lineIndex: number; entryId: string; score: number };

const words = (s: string | null | undefined) => new Set(norm(s ?? "").split(/[ /.]+/).filter((w) => w.length >= 4 && !["neft", "rtgs", "imps", "transfer", "payment", "from", "ltd", "limited", "private", "demo"].includes(w)));

/** Score 0–100. Exact amount and side are required. */
export function matchScore(line: StatementRow, e: BookEntry): number {
  const amt = line.credit !== "0.00" ? line.credit : line.debit;
  const dir = line.credit !== "0.00" ? "IN" : "OUT";
  if (dir !== e.direction || !new Decimal(amt).eq(e.amount)) return 0;
  const days = Math.abs(Math.round((Date.parse(line.date) - Date.parse(e.date)) / 86400000));
  if (days > 10) return 0;
  let score = 60 - days * 4;
  const text = `${line.description} ${line.reference ?? ""}`;
  const t = words(text);
  if (e.reference && norm(text).includes(norm(e.reference))) score += 30;
  else if (e.docNo && norm(text).includes(norm(e.docNo))) score += 30;
  const shared = [...words(e.party)].filter((w) => t.has(w)).length;
  score += Math.min(20, shared * 10);
  return Math.max(1, Math.min(100, score));
}

/** One-to-one greedy matching by score; suggestions at or above `min` (default 50) only. */
export function autoMatch(lines: StatementRow[], entries: BookEntry[], min = 50): MatchSuggestion[] {
  const all: MatchSuggestion[] = [];
  lines.forEach((l, i) => entries.forEach((e) => { const s = matchScore(l, e); if (s >= min) all.push({ lineIndex: i, entryId: e.id, score: s }); }));
  all.sort((a, b) => b.score - a.score);
  const usedL = new Set<number>(), usedE = new Set<string>();
  const out: MatchSuggestion[] = [];
  for (const s of all) {
    if (usedL.has(s.lineIndex) || usedE.has(s.entryId)) continue;
    usedL.add(s.lineIndex); usedE.add(s.entryId); out.push(s);
  }
  return out.sort((a, b) => a.lineIndex - b.lineIndex);
}

/** Suggest the customer for an unmatched deposit from its narration. */
export function guessParty<T extends { id: string; name: string }>(description: string, parties: T[]): T | null {
  const t = words(description);
  let best: T | null = null, bestN = 0;
  for (const p of parties) { const n = [...words(p.name)].filter((w) => t.has(w)).length; if (n > bestN) { best = p; bestN = n; } }
  return best;
}
