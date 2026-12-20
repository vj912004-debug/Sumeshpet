/**
 * Demo seed — Phase 4 (people, platform). Built through the real services where they
 * exist: employees, attendance, leave and payroll go through server/services/people,
 * tenders through server/services/tenders. Everything uses clearly fake "Demo" names,
 * fake PAN/UAN/bank numbers and example.com / .local addresses.
 */
import type { PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import { saveEmployee, setAttendance, markAllPresent, applyLeave, decideLeave, saveHoliday, generatePayroll, approvePayroll, postPayroll, markPayrollPaid, syncSiteDays } from "../server/services/people";
import { saveTender, setTenderStatus } from "../server/services/tenders";
import { ensureTemplates } from "../server/services/messaging";
import { createOpeningBill } from "../server/services/accounts";
import { addDays, todayIst } from "../lib/dates";
import { defaultStatus } from "../lib/people";
import { DEFAULT_PRINT } from "../lib/print-template";
import { nextRunAt } from "../lib/insights";
import type { ServiceCtx } from "../server/services/types";

type Ctx = { company: { id: string }; fyId: string; branchId: string; users: Record<string, { id: string; name: string }> };

const TODAY = todayIst();
const ago = (n: number) => addDays(TODAY, -n);
const monthOf = (offset: number) => { const [y, m] = TODAY.split("-").map(Number); return new Date(Date.UTC(y!, m! - 1 + offset, 1)).toISOString().slice(0, 7); };
const daysIn = (period: string) => { const [y, m] = period.split("-").map(Number); return new Date(Date.UTC(y!, m!, 0)).getUTCDate(); };

// code, name, designation, department, basic, hra, conveyance, special, site allowance/day, user email, technician?
const STAFF: [string, string, string, string, number, number, number, number, number, string | null, boolean][] = [
  ["E001", "Demo Plant Head", "Plant head", "PRODUCTION", 42000, 16800, 1600, 9600, 0, "production@demo.sumesh.local", false],
  ["E002", "Demo Fitter One", "Senior fitter", "PRODUCTION", 16000, 6400, 1600, 2000, 0, null, false],
  ["E003", "Demo Fitter Two", "Fitter", "PRODUCTION", 13000, 5200, 1600, 1200, 0, null, false],
  ["E004", "Demo Welder", "Welder", "PRODUCTION", 14000, 5600, 1600, 1500, 0, null, false],
  ["E005", "Demo Electrician", "Panel electrician", "PRODUCTION", 15000, 6000, 1600, 1800, 0, null, false],
  ["E006", "Demo Helper", "Helper", "PRODUCTION", 9500, 3800, 1600, 0, 0, null, false],
  ["E007", "Demo Storekeeper", "Storekeeper", "STORES", 15000, 6000, 1600, 1500, 0, "stores@demo.sumesh.local", false],
  ["E008", "Demo Buyer", "Purchase executive", "PURCHASE", 20000, 8000, 1600, 3000, 0, "purchase@demo.sumesh.local", false],
  ["E009", "Demo QC Engineer", "QC engineer", "PRODUCTION", 22000, 8800, 1600, 3500, 0, "qc@demo.sumesh.local", false],
  ["E010", "Demo Service Head", "Service manager", "SERVICE", 36000, 14400, 1600, 7000, 0, "service@demo.sumesh.local", false],
  ["E011", "Demo Technician", "Field technician", "SERVICE", 16000, 6400, 1600, 2000, 450, "technician@demo.sumesh.local", true],
  ["E012", "Demo Technician Two", "Field technician", "SERVICE", 15000, 6000, 1600, 1500, 450, null, true],
  ["E013", "Demo Technician Three", "Junior technician", "SERVICE", 12000, 4800, 1600, 800, 400, null, true],
  ["E014", "Demo Rental Coordinator", "Rental coordinator", "RENTAL", 21000, 8400, 1600, 3000, 0, "rental@demo.sumesh.local", false],
  ["E015", "Demo Sales Engineer", "Sales engineer", "SALES", 28000, 11200, 1600, 5000, 0, "sales@demo.sumesh.local", false],
  ["E016", "Demo Sales Engineer Mumbai", "Sales engineer", "SALES", 27000, 10800, 1600, 4800, 0, "sales.mum@demo.sumesh.local", false],
  ["E017", "Demo Accountant", "Accounts executive", "ACCOUNTS", 24000, 9600, 1600, 4000, 0, "accounts@demo.sumesh.local", false],
  ["E018", "Demo Office Assistant", "Office assistant", "ADMIN", 11000, 4400, 1600, 600, 0, null, false],
];

export async function seedPlatform(prisma: PrismaClient, c: Ctx) {
  const companyId = c.company.id;
  const as = (u: string): ServiceCtx => ({ companyId, user: c.users[u]!, branchId: c.branchId, fyId: c.fyId });
  const owner = as("owner"), accounts = as("accounts"), sales = as("sales");

  // ── Holidays (this calendar year and next) ──────────────
  const year = Number(TODAY.slice(0, 4));
  for (const y of [year, year + 1]) {
    for (const [md, name] of [["01-26", "Republic Day"], ["03-14", "Holi"], ["08-15", "Independence Day"], ["10-02", "Gandhi Jayanti"], ["10-21", "Diwali"], ["10-22", "New Year (Gujarati)"], ["12-25", "Christmas"]] as const) {
      await saveHoliday(owner, { date: `${y}-${md}`, name }, prisma);
    }
  }
  const holidays = new Set((await prisma.holiday.findMany({ where: { companyId } })).map((h) => h.date.toISOString().slice(0, 10)));

  // ── Employees ───────────────────────────────────────────
  const users = await prisma.user.findMany({ where: { companyId }, select: { id: true, email: true } });
  const techs = await prisma.technician.findMany({ where: { companyId }, orderBy: { createdAt: "asc" } });
  const joinStart = addDays(`${monthOf(-14)}-01`, 0);
  const emp: Record<string, string> = {};
  let techIdx = 0;
  for (const [i, [code, name, designation, department, basic, hra, conv, special, site, email, isTech]] of STAFF.entries()) {
    const n = String(i + 1).padStart(2, "0");
    const e = await saveEmployee(owner, {
      code, name, designation, department, phone: `98000002${n}`, email: email ?? `${code.toLowerCase()}@demo.sumesh.local`,
      joinDate: i === 17 ? `${monthOf(-1)}-10` : addDays(joinStart, -i * 37), dob: `19${80 + (i % 18)}-0${(i % 9) + 1}-1${i % 9}`, gender: i % 5 === 3 ? "F" : "M",
      pan: `ABCPD${String(1000 + i).padStart(4, "0")}${"FGHJKLMNPQRSTUVWXY"[i]}`, uan: `1000000000${n}`, esicNo: basic + hra + conv + special <= 21000 ? `31000000000000${n}`.slice(0, 17) : undefined,
      bankName: "Demo Bank", bankAccount: i === 5 ? undefined : `5010000000${n}`, ifsc: i === 5 ? undefined : "DEMO0001234",
      technicianId: isTech ? techs[techIdx++]?.id ?? null : null, userId: email ? users.find((u) => u.email === email)?.id ?? null : null,
      basic: String(basic), hra: String(hra), conveyance: String(conv), specialAllowance: String(special), siteAllowanceRate: String(site),
      monthlyTds: basic >= 36000 ? "1500" : "0", pfApplicable: true, esiApplicable: true, ptApplicable: true,
    }, prisma, { canSeeSalary: true });
    emp[code] = e.id;
  }

  // ── Leave (applied before attendance so the days show as leave) ─────
  const hr = owner;
  const pm2 = monthOf(-2), pm1 = monthOf(-1), cur = monthOf(0);
  const workday = (period: string, from: number) => { for (let d = from; d <= daysIn(period); d++) { const iso = `${period}-${String(d).padStart(2, "0")}`; if (!defaultStatus(iso, holidays)) return iso; } return `${period}-${String(from).padStart(2, "0")}`; };
  const leave = async (code: string, type: string, from: string, to: string, reason: string, decide?: boolean) => {
    const l = await applyLeave(hr, { employeeId: emp[code]!, leaveType: type, fromDate: from, toDate: to, reason }, prisma);
    if (decide !== undefined) await decideLeave(owner, l.id, decide, decide ? undefined : "Peak dispatch week, please move it", prisma);
    return l;
  };
  await leave("E003", "CL", workday(pm2, 8), workday(pm2, 8), "Family function", true);
  await leave("E012", "SL", workday(pm1, 4), addDays(workday(pm1, 4), 1), "Fever", true);
  await leave("E017", "CL", workday(pm1, 18), workday(pm1, 18), "Bank work", true);
  await leave("E006", "LOP", workday(pm1, 22), addDays(workday(pm1, 22), 2), "Village visit", true);
  await leave("E004", "CL", workday(pm1, 12), workday(pm1, 12), "Personal", false);
  await leave("E015", "EL", addDays(TODAY, 5), addDays(TODAY, 7), "Family trip");
  await leave("E002", "CL", addDays(TODAY, 2), addDays(TODAY, 2), "Child's school event");

  // ── Attendance: two full months and this month to date ──
  const markMonth = async (period: string, last: number) => {
    for (let d = 1; d <= last; d++) {
      const iso = `${period}-${String(d).padStart(2, "0")}`;
      if (iso > TODAY || defaultStatus(iso, holidays)) continue;
      await markAllPresent(hr, iso, prisma);
    }
  };
  await markMonth(pm2, daysIn(pm2));
  await markMonth(pm1, daysIn(pm1));
  // a few absences, half-days and overtime
  const tweak = async (code: string, iso: string, status: string, ot?: string) => {
    if (iso > TODAY || defaultStatus(iso, holidays)) return;
    await setAttendance(hr, { employeeId: emp[code]!, date: iso, status, otHours: ot }, prisma);
  };
  await tweak("E006", workday(pm2, 15), "A");
  await tweak("E018", workday(pm1, 16), "H");
  await tweak("E002", workday(pm1, 25), "P", "3");
  await tweak("E004", workday(pm1, 26), "P", "4");
  await syncSiteDays(hr, pm2, prisma);
  await syncSiteDays(hr, pm1, prisma);
  // this month: everyone present up to the day before yesterday; today left unmarked for the desk
  const curLast = Math.max(0, Number(TODAY.slice(8, 10)) - 2);
  await markMonth(cur, curLast);
  await syncSiteDays(hr, cur, prisma);

  // ── Payroll: month before last paid, last month in draft ───
  const run2 = await generatePayroll(accounts, pm2, prisma);
  await approvePayroll(owner, run2.id, prisma);
  await postPayroll(accounts, run2.id, prisma);
  const bank = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId, kind: "BANK" }, orderBy: { code: "asc" } });
  await markPayrollPaid(accounts, run2.id, { bankAccountId: bank.id, date: `${pm1}-07` <= TODAY ? `${pm1}-07` : TODAY, reference: "Bulk NEFT SAL" + pm2.replace("-", "") }, prisma);
  await generatePayroll(accounts, pm1, prisma);

  // ── Print formats ───────────────────────────────────────
  await prisma.printTemplate.createMany({
    data: [
      { companyId, name: "Sumesh letterhead", docGroup: "SALES", isDefault: true, createdById: c.users.owner!.id, settings: { ...DEFAULT_PRINT, tagline: "Transformer oil filtration plants · service · rentals", headerLines: ["Works: Plot 00, Demo GIDC Estate, Vadodara 390010"], footerText: "Subject to Vadodara jurisdiction. This is a computer-generated document." } },
      { companyId, name: "Purchase (plain)", docGroup: "PURCHASE", isDefault: true, createdById: c.users.owner!.id, settings: { ...DEFAULT_PRINT, accent: "#2F6FB2", showBankDetails: false, footerText: "Quote our PO number on every invoice and challan." } },
    ],
  });

  // ── Message templates and a small outbox ────────────────
  await ensureTemplates(prisma, companyId);
  const at = (h: number) => new Date(Date.now() - h * 3600_000);
  await prisma.messageLog.createMany({
    data: [
      { companyId, channel: "EMAIL", toAddress: "purchase@gptl.example", toName: "Demo Gujarat Power Transmission Ltd", templateKey: "doc.send", subject: "Quotation from Sumesh Petroleum", body: "Dear Sir/Madam,\n\nPlease find our quotation attached.\n\nRegards,\nDemo Sales", status: "SENT", provider: "sandbox-email", sentAt: at(30), attempts: 1, createdById: c.users.sales!.id, createdByName: c.users.sales!.name, entity: "SalesDoc", createdAt: at(30) },
      { companyId, channel: "WHATSAPP", toAddress: "919800000101", toName: "Demo Purchase Head", templateKey: "payment.reminder", body: "Hello Demo Gujarat Power Transmission Ltd,\n\nOur records show ₹4,80,000 outstanding.", status: "SENT", provider: "sandbox-whatsapp", sentAt: at(20), attempts: 1, createdById: c.users.accounts!.id, createdByName: c.users.accounts!.name, createdAt: at(20) },
      { companyId, channel: "EMAIL", toAddress: "stores@demo-cables.example", toName: "Demo Cables Ltd", templateKey: "dispatch.notice", subject: "Dispatched", body: "Your material has been dispatched.", status: "FAILED", provider: "sandbox-email", error: "Mailbox unavailable (550)", attempts: 4, createdById: c.users.sales!.id, createdByName: c.users.sales!.name, createdAt: at(6) },
    ],
  });

  // ── Customer portal login ───────────────────────────────
  const gptl = await prisma.customer.findFirstOrThrow({ where: { companyId, name: "Demo Gujarat Power Transmission Ltd" } });
  const portal = await prisma.user.create({ data: { name: "Demo Customer (GPTL)", email: "customer@demo.sumesh.local", phone: "9800000101", companyId, customerId: gptl.id, emailVerified: true, createdById: c.users.owner!.id } });
  await prisma.account.create({ data: { userId: portal.id, accountId: portal.id, providerId: "credential", password: await hashPassword("Demo@1234") } });
  await prisma.auditLog.create({ data: { companyId, userId: c.users.owner!.id, userName: c.users.owner!.name, action: "create", entity: "PortalUser", entityId: portal.id, label: `${portal.name} · ${gptl.name}` } });

  // ── Opening payables migrated from STERP (bill-wise) ────
  const vendors = await prisma.vendor.findMany({ where: { companyId }, orderBy: { name: "asc" }, take: 2 });
  for (const [i, v] of vendors.entries()) {
    await createOpeningBill(accounts, { partyType: "VENDOR", partyId: v.id, partyName: v.name, billNo: `STERP/OB/${101 + i}`, billDate: ago(70 + i * 20), dueDate: ago(40 + i * 20), amount: i ? "38500.00" : "126400.00" }, prisma);
  }

  // ── Tenders ─────────────────────────────────────────────
  const t1 = await saveTender(sales, { tenderNo: "DEMO/GETCO/2026/114", title: "Supply of 6000 LPH double-stage transformer oil filtration plant", authority: "Demo State Transmission Corp", customerId: gptl.id, portal: "nProcure", publishedOn: ago(20), dueDate: addDays(TODAY, 2), estimatedValue: "3200000", emdAmount: "64000", emdMode: "ONLINE", emdRef: "UTR DEMO4471" }, prisma);
  const t2 = await saveTender(sales, { tenderNo: "GEM/2026/B/5500012", title: "Annual rate contract: oil filtration service at 132 kV substations", authority: "Demo Power Distribution Ltd", portal: "GeM", publishedOn: ago(60), dueDate: ago(35), estimatedValue: "1850000", quotedValue: "1720000", emdAmount: "0", emdMode: "EXEMPT" }, prisma);
  await setTenderStatus(sales, t2.id, "SUBMITTED", "Bid uploaded", prisma);
  await setTenderStatus(sales, t2.id, "WON", "LoA DEMO/LOA/88", prisma);
  const t3 = await saveTender(sales, { tenderNo: "DEMO/MSETCL/TN/3321", title: "Hire of oil filtration machines, 12 months", authority: "Demo Maharashtra Transmission", portal: "eProcure", publishedOn: ago(80), dueDate: ago(50), estimatedValue: "2400000", quotedValue: "2310000", emdAmount: "48000", emdMode: "BG", bgNo: "BG/DEMO/0091", bgBank: "Demo Bank", bgAmount: "48000", bgExpiry: addDays(TODAY, 12) }, prisma);
  await setTenderStatus(sales, t3.id, "SUBMITTED", "Physical copy couriered", prisma);
  await setTenderStatus(sales, t3.id, "LOST", "L2 by 3.5%", prisma);
  await saveTender(sales, { tenderNo: "DEMO/NTPC/PUR/778", title: "Vacuum dehydration plant 4000 LPH with online BDV", authority: "Demo Thermal Power Corp", portal: "eProcure", publishedOn: ago(5), dueDate: addDays(TODAY, 18), estimatedValue: "2650000", emdAmount: "53000", emdMode: "DD" }, prisma);
  void t1;

  // ── A scheduled report and a saved view ─────────────────
  await prisma.scheduledReport.create({ data: { companyId, createdById: c.users.owner!.id, createdByName: c.users.owner!.name, reportKey: "receivables-ageing", name: "Monday receivables", frequency: "WEEKLY", dayOf: 1, hour: 8, recipients: "owner@demo.sumesh.local", params: {}, nextRunAt: nextRunAt("WEEKLY", 8, 1, new Date()) } });
  await prisma.savedFilter.create({ data: { companyId, userId: c.users.owner!.id, path: "/insights/reports", name: "Sales register · this month", query: `r=sales-register&from=${cur}-01&to=${TODAY}`, shared: true } });

  console.log(`✔ Phase 4: ${STAFF.length} employees, attendance ${pm2}…${cur}, payroll ${pm2} (paid) + ${pm1} (draft), 4 tenders, portal login customer@demo.sumesh.local`);
}
