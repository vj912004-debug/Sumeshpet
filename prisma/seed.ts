/**
 * Demo seed — Phase 0 platform data; Phase 1 sell data comes from ./seed-sell.ts.
 * Creates the company, branches, FYs, number series, roles (from templates),
 * one demo user per role, notifications and a little audit history.
 * All people and customers are clearly fake ("Demo …").
 *
 * Run: npm run db:seed   (idempotent: wipes and recreates demo data)
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import { ROLE_TEMPLATES } from "../lib/permissions";
import { DOC_TYPES } from "../lib/number-series";
import { fyRange } from "../lib/fy";
import { gstinCheckChar } from "../lib/gstin";
import { seedSell } from "./seed-sell";
import { seedRentServe } from "./seed-rent-serve";
import { seedMakeBuyMoney } from "./seed-make-buy-money";
import { seedAi } from "./seed-ai";
import { seedPlatform } from "./seed-platform";

const prisma = new PrismaClient();
const PASSWORD = "Demo@1234";

/** Build a checksum-valid demo GSTIN from state + PAN. */
const demoGstin = (state: string, pan: string, entity = "1") => {
  const first14 = `${state}${pan}${entity}Z`;
  return first14 + gstinCheckChar(first14);
};

const USERS: { key: string; name: string; email: string; branch: "VAD" | "MUM" }[] = [
  { key: "owner", name: "Demo Owner", email: "owner@demo.sumesh.local", branch: "VAD" },
  { key: "sales", name: "Demo Sales", email: "sales@demo.sumesh.local", branch: "VAD" },
  { key: "sales", name: "Demo Sales Mumbai", email: "sales.mum@demo.sumesh.local", branch: "MUM" },
  { key: "production", name: "Demo Production", email: "production@demo.sumesh.local", branch: "VAD" },
  { key: "stores", name: "Demo Stores", email: "stores@demo.sumesh.local", branch: "VAD" },
  { key: "purchase", name: "Demo Purchase", email: "purchase@demo.sumesh.local", branch: "VAD" },
  { key: "qc", name: "Demo QC", email: "qc@demo.sumesh.local", branch: "VAD" },
  { key: "service_manager", name: "Demo Service Manager", email: "service@demo.sumesh.local", branch: "VAD" },
  { key: "technician", name: "Demo Technician", email: "technician@demo.sumesh.local", branch: "VAD" },
  { key: "rental_manager", name: "Demo Rental Manager", email: "rental@demo.sumesh.local", branch: "VAD" },
  { key: "accounts", name: "Demo Accounts", email: "accounts@demo.sumesh.local", branch: "VAD" },
  { key: "viewer", name: "Demo Viewer", email: "viewer@demo.sumesh.local", branch: "VAD" },
];

async function wipe() {
  // Phase 5 tables (AI)
  await prisma.aiToolCall.deleteMany();
  await prisma.aiMessage.deleteMany();
  await prisma.aiConversation.deleteMany();
  // Phase 4 tables (people, platform)
  await prisma.payrollLine.deleteMany();
  await prisma.payrollRun.deleteMany();
  await prisma.leaveRequest.deleteMany();
  await prisma.attendanceDay.deleteMany();
  await prisma.holiday.deleteMany();
  await prisma.employee.deleteMany();
  await prisma.openingBill.deleteMany();
  await prisma.tender.deleteMany();
  await prisma.scheduledReport.deleteMany();
  await prisma.savedFilter.deleteMany();
  await prisma.importMapping.deleteMany();
  await prisma.messageLog.deleteMany();
  await prisma.messageTemplate.deleteMany();
  await prisma.printTemplate.deleteMany();
  // Phase 3 tables (make, buy, money)
  await prisma.bankStatementLine.deleteMany();
  await prisma.bankStatement.deleteMany();
  await prisma.paymentAllocation.deleteMany();
  await prisma.vendorPayment.deleteMany();
  await prisma.receiptAllocation.deleteMany();
  await prisma.receipt.deleteMany();
  await prisma.journalLine.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.ledgerAccount.updateMany({ data: { parentId: null } });
  await prisma.ledgerAccount.deleteMany();
  await prisma.testCertificate.deleteMany();
  await prisma.qcInspection.deleteMany();
  await prisma.productionJobCard.deleteMany();
  await prisma.orderBomLine.deleteMany();
  await prisma.workOrder.deleteMany();
  await prisma.bomChange.deleteMany();
  await prisma.bomTemplateLine.deleteMany();
  await prisma.bomTemplate.deleteMany();
  await prisma.rfqQuote.deleteMany();
  await prisma.purchaseDocLine.deleteMany();
  await prisma.purchaseDoc.deleteMany();
  await prisma.stockDocLine.deleteMany();
  await prisma.stockDoc.deleteMany();
  await prisma.stockLedger.deleteMany();
  await prisma.stockBalance.deleteMany();
  // Phase 2 tables (rent + serve)
  await prisma.oilReading.deleteMany();
  await prisma.siteReport.deleteMany();
  await prisma.labReport.deleteMany();
  await prisma.expenseLine.deleteMany();
  await prisma.expenseClaim.deleteMany();
  await prisma.serviceVisit.deleteMany();
  await prisma.amcVisit.deleteMany();
  await prisma.serviceCall.deleteMany();
  await prisma.amcEquipment.deleteMany();
  await prisma.amcContract.deleteMany();
  await prisma.customerEquipment.deleteMany();
  await prisma.technician.deleteMany();
  await prisma.oilTestParameter.deleteMany();
  await prisma.rentalInvoiceRun.deleteMany();
  await prisma.damageAssessment.deleteMany();
  await prisma.rentalBooking.deleteMany();
  await prisma.maintenanceSpare.deleteMany();
  await prisma.maintenanceJob.deleteMany();
  await prisma.rentalChallanLine.deleteMany();
  await prisma.rentalChallan.deleteMany();
  await prisma.rentalAmendment.deleteMany();
  await prisma.rentalContractLine.deleteMany();
  await prisma.rentalContract.deleteMany();
  await prisma.rentalRateCard.deleteMany();
  await prisma.rentalMachine.deleteMany();
  // Phase 1 tables first (they reference customers, items and users)
  await prisma.approvalRequest.deleteMany();
  await prisma.approvalRule.deleteMany();
  await prisma.documentLink.deleteMany();
  await prisma.paymentMilestone.deleteMany();
  await prisma.salesDocLine.deleteMany();
  await prisma.salesDoc.deleteMany();
  await prisma.leadActivity.deleteMany();
  await prisma.lead.deleteMany();
  await prisma.customerContact.deleteMany();
  await prisma.customerAddress.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.vendorContact.deleteMany();
  await prisma.vendor.deleteMany();
  await prisma.itemPrice.deleteMany();
  await prisma.item.deleteMany();
  await prisma.priceList.deleteMany();
  await prisma.termsTemplate.deleteMany();
  await prisma.location.deleteMany();
  await prisma.taxRate.deleteMany();
  await prisma.uom.deleteMany();
  // order matters (FKs)
  await prisma.notification.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.numberSeries.deleteMany();
  await prisma.session.deleteMany();
  await prisma.account.deleteMany();
  await prisma.verification.deleteMany();
  await prisma.user.deleteMany();
  await prisma.permission.deleteMany();
  await prisma.hiddenField.deleteMany();
  await prisma.role.deleteMany();
  await prisma.financialYear.deleteMany();
  await prisma.companyBankAccount.deleteMany();
  await prisma.branch.deleteMany();
  await prisma.company.deleteMany();
}

async function main() {
  console.log("Seeding demo data…");
  await wipe();

  const PAN = "AAKCS4821M"; // demo PAN (not real)
  const company = await prisma.company.create({
    data: {
      legalName: "Sumesh Petroleum Pvt Ltd",
      tradeName: "Sumesh Petroleum",
      gstin: demoGstin("24", PAN),
      pan: PAN,
      stateCode: "24",
      addressLine1: "Plot 000 (demo), GIDC Makarpura",
      city: "Vadodara",
      state: "Gujarat",
      pincode: "390010",
      phone: "+91 00000 00000",
      email: "info@demo.sumesh.local",
      website: "https://example.com",
    },
  });

  const vad = await prisma.branch.create({
    data: { companyId: company.id, code: "VAD", name: "Vadodara works (HO)", gstin: company.gstin, stateCode: "24", addressLine1: company.addressLine1, city: "Vadodara", state: "Gujarat", pincode: "390010", isHeadOffice: true },
  });
  const mum = await prisma.branch.create({
    data: { companyId: company.id, code: "MUM", name: "Mumbai sales office", gstin: demoGstin("27", PAN), stateCode: "27", addressLine1: "Unit 0 (demo), Andheri East", city: "Mumbai", state: "Maharashtra", pincode: "400069" },
  });
  const branches = { VAD: vad, MUM: mum };

  await prisma.companyBankAccount.createMany({
    data: [
      { companyId: company.id, bankName: "Demo Bank of India", branchName: "Makarpura", accountName: company.legalName, accountNumber: "000012345678", ifsc: "DEMO0000123", isDefault: true },
      { companyId: company.id, bankName: "Sample Co-op Bank", branchName: "Alkapuri", accountName: company.legalName, accountNumber: "000098765432", ifsc: "SMPL0000456" },
    ],
  });

  // Financial years: previous (closed) + current, derived from today's date.
  const now = new Date();
  const cur = fyRange(now);
  const prevDate = new Date(`${cur.start}T00:00:00+05:30`);
  prevDate.setDate(prevDate.getDate() - 1);
  const prev = fyRange(prevDate);
  const fyPrev = await prisma.financialYear.create({ data: { companyId: company.id, code: prev.code, startDate: new Date(prev.start), endDate: new Date(prev.end), isClosed: true } });
  const fyCur = await prisma.financialYear.create({ data: { companyId: company.id, code: cur.code, startDate: new Date(cur.start), endDate: new Date(cur.end), isCurrent: true } });

  // Number series per doc type per FY (company-wide; branch-specific series are optional).
  const issued: Record<string, number> = { LEAD: 212, QTN: 145, CPO: 61, PI: 58, SO: 54, WO: 49, PO: 318, GRN: 297, TI: 402, DC: 166, RCPT: 388, SC: 133, RC: 27, AMC: 19 };
  for (const fy of [fyPrev, fyCur]) {
    await prisma.numberSeries.createMany({
      data: Object.values(DOC_TYPES).map((t) => ({
        companyId: company.id,
        docType: t.code,
        fyId: fy.id,
        prefix: t.prefix,
        pattern: "{PREFIX}/{FY}/{SEQ}",
        padding: 4,
        lastValue: fy.id === fyCur.id ? Math.round((issued[t.code] ?? 10) * 0.7) : (issued[t.code] ?? 10),
      })),
    });
  }

  // Roles from templates
  const roles: Record<string, string> = {};
  for (const t of ROLE_TEMPLATES) {
    const role = await prisma.role.create({ data: { companyId: company.id, key: t.key, name: t.name, description: t.description, isSystem: true } });
    roles[t.key] = role.id;
    if (t.grants.length) {
      await prisma.permission.createMany({
        data: t.grants.map((g) => {
          const [module, action] = g.split(":") as [string, string];
          return { roleId: role.id, module, action };
        }),
        skipDuplicates: true,
      });
    }
    if (t.hidden.length) {
      await prisma.hiddenField.createMany({
        data: t.hidden.map((h) => {
          const [entity, field] = h.split(".") as [string, string];
          return { roleId: role.id, entity, field };
        }),
      });
    }
  }

  // Users (+ credential accounts)
  const hash = await hashPassword(PASSWORD);
  const userIds: Record<string, string> = {};
  for (const u of USERS) {
    const user = await prisma.user.create({
      data: { name: u.name, email: u.email, emailVerified: true, companyId: company.id, branchId: branches[u.branch].id, roleId: roles[u.key]!, phone: null },
    });
    await prisma.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
    userIds[u.email] = user.id;
  }
  const owner = userIds["owner@demo.sumesh.local"]!;

  // Notifications — shape the Today view for a few roles.
  const at = (days: number, hour: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const N = (userId: string, kind: string, title: string, body: string, href: string, dueAt: Date) => ({ companyId: company.id, userId, kind, title, body, href, dueAt });
  const sales = userIds["sales@demo.sumesh.local"]!;
  const rental = userIds["rental@demo.sumesh.local"]!;
  const service = userIds["service@demo.sumesh.local"]!;
  const accounts = userIds["accounts@demo.sumesh.local"]!;
  await prisma.notification.createMany({
    data: [
      N(owner, "info", "Daily briefing ready", "3 orders won, ₹42.6 L collected, 2 rental returns this week", "/today", at(0, 9)),
      N(accounts, "attention", "Payments due today", "4 vendor bills · ₹6.8 L (TDS 194C applies to 2)", "/money/payments", at(0, 12)),
      N(accounts, "overdue", "Receivable overdue 90+ days", "Demo Cables Ltd · ₹8.2 L", "/money/receipts", at(-3, 10)),
    ],
  });

  // A little audit history so the log and timelines are not empty.
  const userName = (email: string) => USERS.find((u) => u.email === email)!.name;
  const minus = (h: number) => new Date(Date.now() - h * 3600_000);
  await prisma.auditLog.createMany({
    data: [
      { companyId: company.id, userId: owner, userName: "Demo Owner", action: "create", entity: "Company", entityId: company.id, label: company.legalName, after: { legalName: company.legalName }, diff: { legalName: [null, company.legalName] }, createdAt: minus(240) },
      ...USERS.filter((u) => u.key !== "owner").map((u, i) => ({
        companyId: company.id, userId: owner, userName: "Demo Owner", action: "create", entity: "User", entityId: userIds[u.email]!, label: u.name,
        after: { name: u.name, email: u.email }, diff: { name: [null, u.name], email: [null, u.email] }, createdAt: minus(200 - i * 5),
      })),
      { companyId: company.id, userId: owner, userName: "Demo Owner", action: "update", entity: "NumberSeries", entityId: "seed", label: "TI series", diff: { padding: [3, 4] }, createdAt: minus(30) },
      { companyId: company.id, userId: sales, userName: userName("sales@demo.sumesh.local"), action: "login", entity: "User", entityId: sales, label: "Demo Sales", ip: "10.0.0.24", createdAt: minus(3) },
    ],
  });

  // Phase 1: masters, leads and sales documents (through the real services)
  const byEmail = (e: string) => ({ id: userIds[e]!, name: userName(e) });
  await seedSell(prisma, { company, fyId: fyCur.id, branchId: vad.id, users: { owner: byEmail("owner@demo.sumesh.local"), sales: byEmail("sales@demo.sumesh.local") } });

  // Phase 2: fleet, rental contracts and invoices, service calls, AMCs, oil histories
  await seedRentServe(prisma, { company, fyId: fyCur.id, branchId: vad.id, users: { owner: byEmail("owner@demo.sumesh.local"), rental: byEmail("rental@demo.sumesh.local"), service: byEmail("service@demo.sumesh.local"), technician: byEmail("technician@demo.sumesh.local") } });

  // Phase 3: stock, BOMs, work orders, purchase chain, dispatch with e-invoice, receipts, bank statement
  const u = (k: string) => byEmail(`${k}@demo.sumesh.local`);
  await seedMakeBuyMoney(prisma, { company, fyId: fyCur.id, fyStart: cur.start, branchId: vad.id, users: { owner: u("owner"), production: u("production"), stores: u("stores"), purchase: u("purchase"), qc: u("qc"), accounts: u("accounts"), sales: u("sales") } });

  // Phase 4: employees, attendance, leave, payroll, print formats, messaging, portal login, tenders
  await seedPlatform(prisma, { company, fyId: fyCur.id, branchId: vad.id, users: { owner: u("owner"), accounts: u("accounts"), sales: u("sales") } });

  // Phase 5: AI-drafted quote and bill, a sample conversation and tool-call log, briefing schedule
  await seedAi(prisma, { company, fyId: fyCur.id, branchId: vad.id, users: { owner: u("owner"), sales: u("sales"), purchase: u("purchase") } });

  console.log(`✔ Company ${company.legalName} (${company.gstin})`);
  console.log(`✔ FY ${fyPrev.code} (closed), FY ${fyCur.code} (current)`);
  console.log(`✔ ${ROLE_TEMPLATES.length} roles, ${USERS.length} users — password for all: ${PASSWORD}`);
  console.log("  Sign in as owner@demo.sumesh.local");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
