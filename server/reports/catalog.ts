/**
 * Report library. Each report declares the permission module it reads, its
 * parameters, and a `run` that returns typed columns and plain rows. The same
 * definitions drive the on-screen table, the Excel export and scheduled e-mails
 * (the worker imports this file, so nothing here may be "server-only").
 */
import Decimal from "decimal.js";
import { prisma } from "../db";
import { isoDate, todayIst, addDays } from "@/lib/dates";
import { periodDates, summariseMonth, DEPARTMENTS } from "@/lib/people";
import { slaPct } from "@/lib/insights";
import { CALL_KIND_LABEL } from "@/lib/rent-serve";
import { receivables, payables } from "../queries/money";

export type ColType = "text" | "money" | "number" | "date" | "pct";
export type ReportColumn = { key: string; label: string; type: ColType };
export type ReportResult = { columns: ReportColumn[]; rows: Record<string, string | number | null>[]; note?: string };
export type ReportParams = { from?: string; to?: string; asOf?: string; period?: string };
export type ParamKind = "range" | "asOf" | "period";

export type ReportDef = {
  key: string; name: string; group: "Sales" | "Money" | "Stock & purchase" | "Rental" | "Service" | "People";
  description: string; module: string; params: ParamKind;
  /** a hidden field that, when hidden for the role, blocks the report entirely */
  sensitive?: { entity: string; field: string };
  run: (companyId: string, p: Required<ReportParams>) => Promise<ReportResult>;
};

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const n = (v: Decimal.Value | { toString(): string } | null | undefined) => D(v).toDecimalPlaces(2).toNumber();
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const between = (p: Required<ReportParams>) => ({ gte: day(p.from), lte: day(p.to) });
const col = (key: string, label: string, type: ColType = "text"): ReportColumn => ({ key, label, type });

export const REPORTS: ReportDef[] = [
  // ── Sales ──
  {
    key: "sales-register", name: "Sales register", group: "Sales", module: "money.invoice", params: "range",
    description: "Every tax invoice and credit note in the period with GST split.",
    run: async (companyId, p) => {
      const docs = await prisma.salesDoc.findMany({ where: { companyId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] }, docDate: between(p) }, orderBy: [{ docDate: "asc" }, { docNo: "asc" }] });
      const s = (d: (typeof docs)[number], v: { toString(): string }) => (d.docType === "CN" ? -n(v) : n(v));
      return {
        columns: [col("date", "Date", "date"), col("docNo", "Doc no."), col("type", "Type"), col("customer", "Customer"), col("gstin", "GSTIN"), col("line", "Business"), col("taxable", "Taxable", "money"), col("cgst", "CGST", "money"), col("sgst", "SGST", "money"), col("igst", "IGST", "money"), col("total", "Total", "money")],
        rows: docs.map((d) => ({ date: isoDate(d.docDate), docNo: d.docNo, type: d.docType === "CN" ? "Credit note" : "Invoice", customer: d.customerName, gstin: d.billingGstin ?? "", line: d.kind, taxable: s(d, d.taxableTotal), cgst: s(d, d.cgstTotal), sgst: s(d, d.sgstTotal), igst: s(d, d.igstTotal), total: s(d, d.grandTotal) })),
      };
    },
  },
  {
    key: "sales-by-customer", name: "Sales by customer", group: "Sales", module: "money.invoice", params: "range",
    description: "Net sales (invoices less credit notes, before GST) per customer, highest first.",
    run: async (companyId, p) => {
      const docs = await prisma.salesDoc.findMany({ where: { companyId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] }, docDate: between(p) }, select: { customerId: true, customerName: true, docType: true, taxableTotal: true } });
      const m = new Map<string, { customer: string; invoices: number; net: Decimal }>();
      for (const d of docs) { const e = m.get(d.customerId) ?? { customer: d.customerName, invoices: 0, net: new Decimal(0) }; if (d.docType === "TI") e.invoices++; e.net = d.docType === "CN" ? e.net.sub(D(d.taxableTotal)) : e.net.add(D(d.taxableTotal)); m.set(d.customerId, e); }
      const total = [...m.values()].reduce((s, e) => s.add(e.net), new Decimal(0));
      return {
        columns: [col("customer", "Customer"), col("invoices", "Invoices", "number"), col("net", "Net sales", "money"), col("share", "Share", "pct")],
        rows: [...m.values()].sort((a, b) => b.net.cmp(a.net)).map((e) => ({ customer: e.customer, invoices: e.invoices, net: n(e.net), share: total.gt(0) ? e.net.div(total).mul(100).toDecimalPlaces(1).toNumber() : 0 })),
      };
    },
  },
  {
    key: "quote-conversion", name: "Quotation conversion", group: "Sales", module: "sell.quotation", params: "range",
    description: "Quotations issued in the period, by salesperson: won, lost, open and conversion rate.",
    run: async (companyId, p) => {
      const qs = await prisma.salesDoc.findMany({ where: { companyId, docType: "QTN", docDate: between(p), status: { notIn: ["DRAFT", "REVISED", "CANCELLED"] } }, select: { status: true, taxableTotal: true, salespersonId: true } });
      const users = await prisma.user.findMany({ where: { id: { in: qs.map((q) => q.salespersonId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
      const m = new Map<string, { who: string; count: number; won: number; lost: number; open: number; value: Decimal; wonValue: Decimal }>();
      for (const q of qs) {
        const k = q.salespersonId ?? "-";
        const e = m.get(k) ?? { who: users.find((u) => u.id === k)?.name ?? "Unassigned", count: 0, won: 0, lost: 0, open: 0, value: new Decimal(0), wonValue: new Decimal(0) };
        e.count++; e.value = e.value.add(D(q.taxableTotal));
        if (["CONVERTED", "PARTIALLY_CONVERTED"].includes(q.status)) { e.won++; e.wonValue = e.wonValue.add(D(q.taxableTotal)); } else if (q.status === "LOST") e.lost++; else e.open++;
        m.set(k, e);
      }
      return {
        columns: [col("who", "Salesperson"), col("count", "Quotes", "number"), col("won", "Won", "number"), col("lost", "Lost", "number"), col("open", "Open", "number"), col("value", "Quoted value", "money"), col("wonValue", "Won value", "money"), col("rate", "Win rate", "pct")],
        rows: [...m.values()].map((e) => ({ who: e.who, count: e.count, won: e.won, lost: e.lost, open: e.open, value: n(e.value), wonValue: n(e.wonValue), rate: e.won + e.lost ? Math.round((e.won / (e.won + e.lost)) * 1000) / 10 : null })),
      };
    },
  },
  {
    key: "order-book", name: "Order book", group: "Sales", module: "sell.sales-order", params: "asOf",
    description: "Open sales orders with promised delivery and the value still to invoice.",
    run: async (companyId, p) => {
      const so = await prisma.salesDoc.findMany({ where: { companyId, docType: "SO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] }, docDate: { lte: day(p.asOf) } }, include: { milestones: true }, orderBy: { deliveryDate: "asc" } });
      return {
        columns: [col("docNo", "SO no."), col("date", "Order date", "date"), col("customer", "Customer"), col("delivery", "Delivery by", "date"), col("late", "Days late", "number"), col("value", "Order value", "money"), col("pending", "To invoice", "money")],
        rows: so.map((o) => {
          const pending = o.milestones.length ? o.milestones.filter((m) => m.status === "PENDING").reduce((s, m) => s.add(D(m.amount)), new Decimal(0)) : D(o.taxableTotal);
          const late = o.deliveryDate && isoDate(o.deliveryDate) < p.asOf ? Math.round((Date.parse(p.asOf) - o.deliveryDate.getTime()) / 86400000) : null;
          return { docNo: o.docNo, date: isoDate(o.docDate), customer: o.customerName, delivery: o.deliveryDate ? isoDate(o.deliveryDate) : null, late, value: n(o.taxableTotal), pending: n(pending) };
        }),
      };
    },
  },
  // ── Money ──
  {
    key: "receivables-ageing", name: "Receivables ageing", group: "Money", module: "money.receipt", params: "asOf",
    description: "What each customer owes, by days past due, including opening balances.",
    run: async (companyId, p) => {
      const r = await receivables(companyId, p.asOf);
      const amt = (c: (typeof r.byCustomer)[number], b: string) => Number(c.buckets.find((x) => x.bucket === b)?.amount ?? 0);
      return {
        columns: [col("customer", "Customer"), col("notDue", "Not due", "money"), col("d30", "1–30", "money"), col("d60", "31–60", "money"), col("d90", "61–90", "money"), col("d90p", "90+", "money"), col("total", "Total", "money"), col("maxDays", "Oldest (days)", "number"), col("limit", "Credit limit", "money")],
        rows: r.byCustomer.map((c) => ({ customer: c.customerName, notDue: amt(c, "Not due"), d30: amt(c, "1–30"), d60: amt(c, "31–60"), d90: amt(c, "61–90"), d90p: amt(c, "90+"), total: Number(c.total), maxDays: c.maxDays, limit: Number(c.creditLimit) })),
      };
    },
  },
  {
    key: "payables-ageing", name: "Payables ageing", group: "Money", module: "money.payment", params: "asOf",
    description: "What we owe each vendor, by days past due.",
    run: async (companyId, p) => {
      const r = await payables(companyId, p.asOf);
      const amt = (c: (typeof r.byVendor)[number], b: string) => Number(c.buckets.find((x) => x.bucket === b)?.amount ?? 0);
      return {
        columns: [col("vendor", "Vendor"), col("notDue", "Not due", "money"), col("d30", "1–30", "money"), col("d60", "31–60", "money"), col("d90", "61–90", "money"), col("d90p", "90+", "money"), col("total", "Total", "money")],
        rows: r.byVendor.map((c) => ({ vendor: c.vendorName, notDue: amt(c, "Not due"), d30: amt(c, "1–30"), d60: amt(c, "31–60"), d90: amt(c, "61–90"), d90p: amt(c, "90+"), total: Number(c.total) })),
      };
    },
  },
  {
    key: "collections", name: "Collections", group: "Money", module: "money.receipt", params: "range",
    description: "Receipts in the period with mode, TDS and the invoices they settled.",
    run: async (companyId, p) => {
      const rs = await prisma.receipt.findMany({ where: { companyId, status: "POSTED", date: between(p) }, include: { allocations: true }, orderBy: { date: "asc" } });
      return {
        columns: [col("date", "Date", "date"), col("docNo", "Receipt"), col("customer", "Customer"), col("mode", "Mode"), col("reference", "Reference"), col("amount", "Amount", "money"), col("tds", "TDS", "money"), col("bills", "Bills settled", "number"), col("unallocated", "On account", "money")],
        rows: rs.map((r) => ({ date: isoDate(r.date), docNo: r.docNo, customer: r.customerName, mode: r.mode, reference: r.reference ?? "", amount: n(r.amount), tds: n(r.tdsAmount), bills: r.allocations.length, unallocated: n(r.unallocated) })),
      };
    },
  },
  // ── Stock & purchase ──
  {
    key: "stock-summary", name: "Stock summary", group: "Stock & purchase", module: "buy.stock", params: "asOf",
    description: "Quantity and value on hand per item across all locations, with items below reorder level flagged.",
    sensitive: { entity: "StockLedger", field: "value" },
    run: async (companyId) => {
      const bal = await prisma.stockBalance.findMany({ where: { companyId }, include: { item: { select: { code: true, name: true, reorderLevel: true, uom: { select: { code: true } } } } } });
      const m = new Map<string, { code: string; name: string; uom: string; qty: Decimal; value: Decimal; reorder: Decimal }>();
      for (const b of bal) { const e = m.get(b.itemId) ?? { code: b.item.code, name: b.item.name, uom: b.item.uom?.code ?? "", qty: new Decimal(0), value: new Decimal(0), reorder: D(b.item.reorderLevel) }; e.qty = e.qty.add(D(b.qty)); e.value = e.value.add(D(b.value)); m.set(b.itemId, e); }
      const rows = [...m.values()].filter((e) => !e.qty.eq(0) || e.reorder.gt(0)).sort((a, b) => a.code.localeCompare(b.code));
      return {
        columns: [col("code", "Item code"), col("name", "Item"), col("uom", "UoM"), col("qty", "On hand", "number"), col("reorder", "Reorder level", "number"), col("short", "Below reorder"), col("rate", "Avg rate", "money"), col("value", "Value", "money")],
        rows: rows.map((e) => ({ code: e.code, name: e.name, uom: e.uom, qty: e.qty.toNumber(), reorder: e.reorder.toNumber(), short: e.reorder.gt(0) && e.qty.lt(e.reorder) ? "Yes" : "", rate: e.qty.gt(0) ? n(e.value.div(e.qty)) : 0, value: n(e.value) })),
      };
    },
  },
  {
    key: "purchase-register", name: "Purchase register", group: "Stock & purchase", module: "buy.bill", params: "range",
    description: "Vendor bills booked in the period with GST input.",
    sensitive: { entity: "PurchaseDocLine", field: "rate" },
    run: async (companyId, p) => {
      const bills = await prisma.purchaseDoc.findMany({ where: { companyId, docType: "BILL", status: { in: ["APPROVED"] }, docDate: between(p) }, orderBy: { docDate: "asc" } });
      return {
        columns: [col("date", "Date", "date"), col("docNo", "Bill no."), col("vendorInv", "Vendor invoice"), col("vendor", "Vendor"), col("gstin", "GSTIN"), col("taxable", "Taxable", "money"), col("cgst", "CGST", "money"), col("sgst", "SGST", "money"), col("igst", "IGST", "money"), col("total", "Total", "money")],
        rows: bills.map((b) => ({ date: isoDate(b.docDate), docNo: b.docNo, vendorInv: b.vendorInvoiceNo ?? "", vendor: b.vendorName ?? "", gstin: b.vendorGstin ?? "", taxable: n(b.taxableTotal), cgst: n(b.cgstTotal), sgst: n(b.sgstTotal), igst: n(b.igstTotal), total: n(b.grandTotal) })),
      };
    },
  },
  // ── Rental ──
  {
    key: "fleet-utilisation", name: "Fleet utilisation", group: "Rental", module: "rent.fleet", params: "range",
    description: "Days each machine was on hire in the period and its utilisation.",
    run: async (companyId, p) => {
      const [machines, lines] = await Promise.all([
        prisma.rentalMachine.findMany({ where: { companyId, isActive: true }, orderBy: { name: "asc" } }),
        prisma.rentalContractLine.findMany({ where: { contract: { companyId }, dispatchedAt: { lte: day(p.to) }, OR: [{ returnedAt: null }, { returnedAt: { gte: day(p.from) } }] }, select: { machineId: true, dispatchedAt: true, returnedAt: true, contract: { select: { customerName: true } } } }),
      ]);
      const span = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86400000) + 1;
      return {
        columns: [col("machine", "Machine"), col("serial", "Serial no."), col("status", "Status now"), col("days", "Days on hire", "number"), col("util", "Utilisation", "pct"), col("customers", "Hired by")],
        rows: machines.map((m) => {
          const ls = lines.filter((l) => l.machineId === m.id);
          let days = 0;
          for (const l of ls) { const a = Math.max(Date.parse(p.from), l.dispatchedAt!.getTime()); const b = Math.min(Date.parse(p.to), l.returnedAt?.getTime() ?? Date.parse(p.to)); if (b >= a) days += Math.round((b - a) / 86400000) + 1; }
          days = Math.min(days, span);
          return { machine: m.name, serial: m.serialNo, status: m.status, days, util: Math.round((days / span) * 1000) / 10, customers: [...new Set(ls.map((l) => l.contract.customerName))].join(", ") };
        }),
      };
    },
  },
  {
    key: "rental-billing", name: "Rental billing register", group: "Rental", module: "rent.billing", params: "range",
    description: "Rental invoices raised in the period by contract.",
    run: async (companyId, p) => {
      const docs = await prisma.salesDoc.findMany({ where: { companyId, docType: "TI", kind: "RENTAL", status: { in: ["APPROVED", "SENT"] }, docDate: between(p) }, orderBy: { docDate: "asc" } });
      return {
        columns: [col("date", "Date", "date"), col("docNo", "Invoice"), col("customer", "Customer"), col("from", "Period from", "date"), col("to", "Period to", "date"), col("taxable", "Taxable", "money"), col("total", "Total", "money"), col("balance", "Unpaid", "money")],
        rows: docs.map((d) => ({ date: isoDate(d.docDate), docNo: d.docNo, customer: d.customerName, from: d.periodFrom ? isoDate(d.periodFrom) : null, to: d.periodTo ? isoDate(d.periodTo) : null, taxable: n(d.taxableTotal), total: n(d.grandTotal), balance: n(D(d.grandTotal).sub(D(d.paidAmount))) })),
      };
    },
  },
  // ── Service ──
  {
    key: "service-sla", name: "Service calls & SLA", group: "Service", module: "serve.call", params: "range",
    description: "Calls reported in the period by type, with response and resolution SLA hit rates.",
    run: async (companyId, p) => {
      const calls = await prisma.serviceCall.findMany({ where: { companyId, reportedAt: { gte: day(p.from), lt: day(addDays(p.to, 1)) }, status: { not: "CANCELLED" } }, select: { kind: true, respondedAt: true, responseDueAt: true, resolvedAt: true, resolutionDueAt: true, reportedAt: true } });
      const m = new Map<string, { n: number; open: number; respOk: number; resOk: number; resolved: number; hours: number }>();
      for (const c of calls) {
        const e = m.get(c.kind) ?? { n: 0, open: 0, respOk: 0, resOk: 0, resolved: 0, hours: 0 };
        e.n++;
        if (c.respondedAt && c.respondedAt <= c.responseDueAt) e.respOk++;
        if (c.resolvedAt) { e.resolved++; e.hours += (c.resolvedAt.getTime() - c.reportedAt.getTime()) / 3600000; if (c.resolvedAt <= c.resolutionDueAt) e.resOk++; } else e.open++;
        m.set(c.kind, e);
      }
      return {
        columns: [col("kind", "Call type"), col("n", "Calls", "number"), col("open", "Still open", "number"), col("resp", "Responded on time", "pct"), col("res", "Resolved on time", "pct"), col("avg", "Avg hours to resolve", "number")],
        rows: [...m.entries()].map(([k, e]) => ({ kind: CALL_KIND_LABEL[k] ?? k, n: e.n, open: e.open, resp: slaPct(e.respOk, e.n), res: slaPct(e.resOk, e.resolved), avg: e.resolved ? Math.round((e.hours / e.resolved) * 10) / 10 : null })),
      };
    },
  },
  {
    key: "technician-utilisation", name: "Technician utilisation", group: "Service", module: "serve.schedule", params: "range",
    description: "Site days planned per technician in the period (lead or crew).",
    run: async (companyId, p) => {
      const [techs, visits] = await Promise.all([
        prisma.technician.findMany({ where: { companyId, isActive: true }, orderBy: { name: "asc" } }),
        prisma.serviceVisit.findMany({ where: { companyId, status: { not: "CANCELLED" }, plannedDate: between(p) }, select: { leadTechnicianId: true, technicianIds: true, plannedDays: true, status: true } }),
      ]);
      const span = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86400000) + 1;
      const workdays = Math.round((span * 6) / 7);
      return {
        columns: [col("tech", "Technician"), col("visits", "Visits", "number"), col("lead", "As lead", "number"), col("days", "Site days", "number"), col("util", "Of working days", "pct")],
        rows: techs.map((t) => {
          const vs = visits.filter((v) => v.leadTechnicianId === t.id || v.technicianIds.includes(t.id));
          const days = vs.reduce((s, v) => s + Math.max(1, v.plannedDays), 0);
          return { tech: t.name, visits: vs.length, lead: vs.filter((v) => v.leadTechnicianId === t.id).length, days, util: workdays ? Math.min(100, Math.round((days / workdays) * 1000) / 10) : null };
        }),
      };
    },
  },
  {
    key: "oil-results", name: "Oil test results", group: "Service", module: "serve.lab", params: "range",
    description: "Lab reports issued in the period with verdicts, for follow-up of failing transformers.",
    run: async (companyId, p) => {
      const labs = await prisma.labReport.findMany({ where: { companyId, status: "ISSUED", docDate: between(p) }, orderBy: { docDate: "asc" } });
      const eqs = await prisma.customerEquipment.findMany({ where: { id: { in: labs.map((l) => l.equipmentId).filter(Boolean) as string[] } }, select: { id: true, name: true, serialNo: true } });
      return {
        columns: [col("date", "Date", "date"), col("docNo", "Report"), col("customer", "Customer"), col("equipment", "Equipment"), col("sample", "Sample no."), col("verdict", "Verdict"), col("remarks", "Remarks")],
        rows: labs.map((l) => { const e = eqs.find((x) => x.id === l.equipmentId); return { date: isoDate(l.docDate), docNo: l.docNo, customer: l.customerName, equipment: e ? `${e.name}${e.serialNo ? ` · ${e.serialNo}` : ""}` : "", sample: l.sampleNo, verdict: l.verdict, remarks: l.remarks ?? "" }; }),
      };
    },
  },
  // ── People ──
  {
    key: "attendance-summary", name: "Attendance summary", group: "People", module: "people.attendance", params: "period",
    description: "Present, absent, leave, site days and overtime per employee for a month.",
    run: async (companyId, p) => {
      const dates = periodDates(p.period);
      const from = dates[0]!, to = dates.at(-1)!;
      const [emps, marks, hols] = await Promise.all([
        prisma.employee.findMany({ where: { companyId, joinDate: { lte: day(to) }, OR: [{ exitDate: null }, { exitDate: { gte: day(from) } }] }, orderBy: [{ department: "asc" }, { code: "asc" }] }),
        prisma.attendanceDay.findMany({ where: { companyId, date: { gte: day(from), lte: day(to) } } }),
        prisma.holiday.findMany({ where: { companyId, date: { gte: day(from), lte: day(to) } } }),
      ]);
      const hs = new Set(hols.map((h) => isoDate(h.date)));
      return {
        columns: [col("code", "Code"), col("name", "Employee"), col("dept", "Department"), col("present", "Present", "number"), col("half", "Half days", "number"), col("absent", "Absent", "number"), col("leave", "Leave", "number"), col("site", "Site days", "number"), col("ot", "OT hours", "number"), col("unmarked", "Unmarked", "number"), col("paid", "Paid days", "number")],
        rows: emps.map((e) => {
          const s = summariseMonth(p.period, marks.filter((m) => m.employeeId === e.id).map((m) => ({ date: isoDate(m.date), status: m.status, atSite: m.atSite, otHours: m.otHours.toString() })), hs, { joinDate: isoDate(e.joinDate), exitDate: e.exitDate ? isoDate(e.exitDate) : undefined });
          return { code: e.code, name: e.name, dept: DEPARTMENTS[e.department] ?? e.department, present: s.present - s.unmarked, half: s.halfDays, absent: s.absent, leave: s.leave, site: s.siteDays, ot: Number(s.otHours), unmarked: s.unmarked, paid: s.paidDays };
        }),
      };
    },
  },
  {
    key: "payroll-register", name: "Payroll register", group: "People", module: "people.payroll", params: "period",
    description: "Earnings, statutory deductions and net pay per employee for a month's payroll run.",
    sensitive: { entity: "Employee", field: "salary" },
    run: async (companyId, p) => {
      const run = await prisma.payrollRun.findUnique({ where: { companyId_period: { companyId, period: p.period } }, include: { lines: { orderBy: [{ department: "asc" }, { empCode: "asc" }] } } });
      if (!run) return { columns: [col("note", "Note")], rows: [], note: "No payroll run for this month yet." };
      return {
        note: `${run.docNo} · ${run.status}`,
        columns: [col("code", "Code"), col("name", "Employee"), col("dept", "Department"), col("paidDays", "Paid days", "number"), col("gross", "Gross", "money"), col("pf", "PF", "money"), col("esi", "ESI", "money"), col("pt", "PT", "money"), col("tds", "TDS", "money"), col("other", "Other", "money"), col("net", "Net pay", "money"), col("erPf", "Employer PF", "money"), col("erEsi", "Employer ESI", "money")],
        rows: run.lines.map((l) => ({ code: l.empCode, name: l.empName, dept: DEPARTMENTS[l.department] ?? l.department, paidDays: n(l.paidDays), gross: n(l.gross), pf: n(l.pfEmployee), esi: n(l.esiEmployee), pt: n(l.pt), tds: n(l.tds), other: n(l.otherDeduction), net: n(l.net), erPf: n(l.pfEmployer), erEsi: n(l.esiEmployer) })),
      };
    },
  },
];

export const reportByKey = (k: string) => REPORTS.find((r) => r.key === k);

/** Fill in defaults: range = this month to date, asOf = today, period = last month. */
export function resolveParams(def: ReportDef, p: ReportParams, today = todayIst()): Required<ReportParams> {
  const valid = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const lastMonth = (() => { const [y, m] = today.split("-").map(Number); return new Date(Date.UTC(y!, m! - 2, 1)).toISOString().slice(0, 7); })();
  let from = valid(p.from) ?? `${today.slice(0, 7)}-01`;
  let to = valid(p.to) ?? today;
  if (from > to) [from, to] = [to, from];
  return { from, to, asOf: valid(p.asOf) ?? today, period: p.period && /^\d{4}-\d{2}$/.test(p.period) ? p.period : lastMonth };
}

export function paramsLabel(def: ReportDef, p: Required<ReportParams>): string {
  if (def.params === "range") return `${p.from} to ${p.to}`;
  if (def.params === "asOf") return `as of ${p.asOf}`;
  return p.period;
}
