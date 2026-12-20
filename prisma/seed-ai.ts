/**
 * Demo seed — Phase 5 (AI). Creates an AI-drafted quotation and purchase bill through the
 * same draft functions the assistant uses, one sample conversation with its tool-call log,
 * and the owner's daily briefing schedule (inactive until the owner turns it on).
 */
import type { PrismaClient } from "@prisma/client";
import { draftQuotation, draftPurchaseBill } from "../server/ai/drafts";
import { BRIEFING_KEY } from "../server/ai/briefing";
import type { ServiceCtx } from "../server/services/types";

type Ctx = { company: { id: string }; fyId: string; branchId: string; users: Record<string, { id: string; name: string }> };

export async function seedAi(prisma: PrismaClient, c: Ctx) {
  const companyId = c.company.id;
  const owner = c.users.owner!, sales = c.users.sales!, purchase = c.users.purchase!;
  const svc = (u: { id: string; name: string }): ServiceCtx => ({ companyId, user: u, branchId: c.branchId, fyId: c.fyId });

  // 1. AI-drafted quotation (as the sales user asked the assistant)
  const steel = await prisma.customer.findFirstOrThrow({ where: { companyId, name: "Demo Steel Works Ltd" } });
  const q = await draftQuotation(svc(sales), { customerId: steel.id, capacityLph: 6000, stages: 2, mounting: "TROLLEY", automation: "PLC", addOns: ["moisture"], source: "assistant", subject: "6000 LPH double stage transformer oil filtration plant" });

  // 2. Conversation with its tool-call log
  const conv = await prisma.aiConversation.create({ data: { companyId, userId: sales.id, userName: sales.name, title: "Draft a quote for a 6000 LPH double-stage plant…", language: "en", provider: "sandbox" } });
  const ask = "Draft a quote for a 6000 LPH double-stage plant for Demo Steel Works, PLC with moisture sensor";
  await prisma.aiMessage.create({ data: { conversationId: conv.id, role: "user", content: ask } });
  await prisma.aiToolCall.create({ data: { companyId, conversationId: conv.id, userId: sales.id, tool: "draft_quotation", input: { customer: "Demo Steel Works", capacityLph: 6000, stages: 2, automation: "PLC", addOns: ["moisture"] }, output: { docNo: q.docNo, grandTotal: q.grandTotal }, status: "OK", durationMs: 412 } });
  await prisma.aiMessage.create({
    data: {
      conversationId: conv.id, role: "assistant", content: `I saved draft quotation **${q.docNo}** for ${q.customerName}. Check the prices and terms, then submit it yourself.`,
      drafts: [{ id: q.id, docNo: q.docNo, href: q.href, label: `Quotation ${q.docNo}` }], links: [], model: "sandbox", stopReason: "end_turn", latencyMs: 430,
    },
  });
  // a denied lookup, so the log shows permissions at work
  const conv2 = await prisma.aiConversation.create({ data: { companyId, userId: sales.id, userName: sales.name, title: "Who owes us money?", language: "en", provider: "sandbox" } });
  await prisma.aiMessage.create({ data: { conversationId: conv2.id, role: "user", content: "Who owes us money?" } });
  await prisma.aiToolCall.create({ data: { companyId, conversationId: conv2.id, userId: sales.id, tool: "get_outstanding", input: {}, status: "DENIED", error: "Your role cannot see receivables.", durationMs: 3 } });
  await prisma.aiMessage.create({ data: { conversationId: conv2.id, role: "assistant", content: "You don't have access to outstanding amounts. Ask someone in Accounts.", model: "sandbox", stopReason: "end_turn", latencyMs: 12 } });

  // 3. AI-drafted purchase bill (as if read from a scanned PDF)
  const vendor = await prisma.vendor.findFirstOrThrow({ where: { companyId, isActive: true }, orderBy: { code: "asc" } });
  const item = await prisma.item.findFirst({ where: { companyId, isActive: true, type: "CONSUMABLE" }, include: { uom: true, taxRate: true } });
  const b = await draftPurchaseBill(svc(purchase), {
    vendorId: vendor.id, invoiceNo: "DEMO-INV-7781", invoiceDate: null,
    lines: [item
      ? { itemId: item.id, description: item.name, hsnSac: item.hsnSac, uomCode: item.uom.code, qty: "20", rate: "185.00", taxRatePct: item.taxRate.ratePct.toString() }
      : { itemId: null, description: "Demo filter cartridges", hsnSac: "842121", uomCode: "NOS", qty: "20", rate: "185.00", taxRatePct: "18" }],
    warnings: ["Seeded example: no file attached."],
  });
  await prisma.aiToolCall.create({ data: { companyId, userId: purchase.id, job: "bill_scan", tool: "bill_scan", input: { fileName: "demo-vendor-bill.pdf", provider: "sandbox" }, output: { docNo: b.docNo }, status: "OK", durationMs: 220 } });

  // 4. Owner briefing schedule, saved but off
  await prisma.scheduledReport.create({ data: { companyId, reportKey: BRIEFING_KEY, name: "Owner briefing", frequency: "DAILY", hour: 8, recipients: "owner@demo.sumesh.local", isActive: false, params: {}, createdById: owner.id, createdByName: owner.name } });
}
