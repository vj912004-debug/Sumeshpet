"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "../session";
import { can, isFieldHidden } from "@/lib/permissions";
import { prisma } from "../db";
import { BusinessError } from "../services/types";
import { saveEquipment, saveTechnician, setTechnicianActive } from "../services/serve-masters";
import { saveCall, closeCall, cancelCall, scheduleVisit, cancelVisit, verifySiteReport, quoteFromCall, invoiceFromCall } from "../services/service-calls";
import { saveLabReport, issueLabReport, cancelLabReport } from "../services/oil";
import { saveAmc, amcFromQuote, activateAmc, cancelAmc, billAmcPeriod, draftRenewal } from "../services/amc";
import { submitExpense, decideExpense } from "../services/expenses";
import type { CallInput, EquipmentInput, TechnicianInput, VisitInput, LabReportInput, AmcInput, ExpenseInput } from "@/lib/schemas/serve";
import { run, serviceCtx, type ActionResult } from "./_util";

function refresh(...paths: string[]) { for (const p of ["/serve/calls", "/serve/schedule", "/today", ...paths]) revalidatePath(p); }

// ── Masters ───────────────────────────────────────────────────

export async function saveEquipmentAction(input: EquipmentInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.equipment", input.id ? "edit" : "create");
    const e = await saveEquipment(await serviceCtx(user), input);
    revalidatePath("/serve/equipment");
    return { id: e.id };
  });
}

export async function saveTechnicianAction(input: TechnicianInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.schedule", input.id ? "edit" : "create");
    const t = await saveTechnician(await serviceCtx(user), input, { canSeeCost: !isFieldHidden(user.permissions, "Technician", "dayRate") });
    revalidatePath("/serve/schedule");
    return { id: t.id };
  });
}

export async function setTechnicianActiveAction(id: string, isActive: boolean): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("serve.schedule", "edit");
    await setTechnicianActive(await serviceCtx(user), id, isActive);
    revalidatePath("/serve/schedule");
    return undefined;
  });
}

// ── Calls and visits ──────────────────────────────────────────

export async function saveCallAction(input: CallInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.call", input.id ? "edit" : "create");
    const c = await saveCall(await serviceCtx(user), input);
    refresh();
    return { id: c.id };
  });
}

type CallOp = { op: "close"; resolution: string } | { op: "cancel"; reason: string } | { op: "quote" } | { op: "invoice" };

export async function callAction(id: string, a: CallOp): Promise<ActionResult<{ docId?: string }>> {
  return run(async () => {
    const mod = a.op === "quote" ? "sell.quotation" : "serve.call";
    const user = await requirePermission(mod, a.op === "cancel" ? "cancel" : a.op === "quote" || a.op === "invoice" ? "create" : "edit");
    const ctx = await serviceCtx(user);
    let docId: string | undefined;
    switch (a.op) {
      case "close": await closeCall(ctx, id, a.resolution); break;
      case "cancel": await cancelCall(ctx, id, a.reason); break;
      case "quote": docId = (await quoteFromCall(ctx, id)).id; break;
      case "invoice": docId = (await invoiceFromCall(ctx, id)).id; break;
    }
    refresh("/money/invoices", "/sell/quotations");
    return { docId };
  });
}

export async function scheduleVisitAction(callId: string, input: VisitInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.schedule", "create");
    const v = await scheduleVisit(await serviceCtx(user), callId, input);
    refresh();
    return { id: v.id };
  });
}

export async function cancelVisitAction(visitId: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("serve.schedule", "cancel");
    await cancelVisit(await serviceCtx(user), visitId);
    refresh();
    return undefined;
  });
}

export async function verifySiteReportAction(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("serve.site-report", "approve");
    await verifySiteReport(await serviceCtx(user), id);
    refresh("/serve/site-reports");
    return undefined;
  });
}

// ── Lab ───────────────────────────────────────────────────────

export async function saveLabReportAction(input: LabReportInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.lab", input.id ? "edit" : "create");
    const r = await saveLabReport(await serviceCtx(user), input);
    revalidatePath("/serve/lab");
    return { id: r.id };
  });
}

export async function labAction(id: string, a: { op: "issue" } | { op: "cancel"; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("serve.lab", a.op === "issue" ? "approve" : "cancel");
    const ctx = await serviceCtx(user);
    if (a.op === "issue") await issueLabReport(ctx, id);
    else await cancelLabReport(ctx, id, a.reason);
    revalidatePath("/serve/lab");
    revalidatePath("/serve/equipment");
    return undefined;
  });
}

// ── AMC ───────────────────────────────────────────────────────

export async function saveAmcAction(input: AmcInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.amc", input.id ? "edit" : "create");
    const a = await saveAmc(await serviceCtx(user), input);
    revalidatePath("/serve/amc");
    return { id: a.id };
  });
}

export async function amcFromQuoteAction(quoteId: string): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.amc", "create");
    const a = await amcFromQuote(await serviceCtx(user), quoteId);
    revalidatePath("/serve/amc");
    revalidatePath(`/sell/quotations/${quoteId}`);
    return { id: a.id };
  });
}

type AmcOp = { op: "activate" } | { op: "cancel"; reason: string } | { op: "bill"; seq: number } | { op: "renew" };

export async function amcAction(id: string, a: AmcOp): Promise<ActionResult<{ docId?: string }>> {
  return run(async () => {
    const user = await requirePermission(a.op === "renew" ? "sell.quotation" : "serve.amc", a.op === "activate" ? "approve" : a.op === "cancel" ? "cancel" : "create");
    const ctx = await serviceCtx(user);
    let docId: string | undefined;
    switch (a.op) {
      case "activate": await activateAmc(ctx, id); break;
      case "cancel": await cancelAmc(ctx, id, a.reason); break;
      case "bill": docId = (await billAmcPeriod(ctx, id, a.seq)).id; break;
      case "renew": docId = (await draftRenewal(ctx, id)).id; break;
    }
    refresh("/serve/amc", "/money/invoices", "/sell/quotations");
    return { docId };
  });
}

// ── Expenses ──────────────────────────────────────────────────

export async function submitExpenseAction(input: ExpenseInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("serve.expense", "create");
    if (!can(user.permissions, "serve.expense", "approve")) {
      // a technician claims only for themselves
      const me = await prisma.technician.findFirst({ where: { companyId: user.companyId, userId: user.id } });
      if (!me) throw new BusinessError("Your login is not linked to a technician profile.");
      input = { ...input, technicianId: me.id };
    }
    const c = await submitExpense(await serviceCtx(user), input);
    revalidatePath("/serve/expenses");
    return { id: c.id };
  });
}

export async function decideExpenseAction(id: string, decision: "APPROVED" | "REJECTED" | "PAID", comment?: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("serve.expense", "approve");
    await decideExpense(await serviceCtx(user), id, decision, comment);
    revalidatePath("/serve/expenses");
    return undefined;
  });
}
