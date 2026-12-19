"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission } from "../session";
import { addLeadActivity, createCustomerFromLead, saveLead, setLeadStage } from "../services/leads";
import type { LeadInput } from "@/lib/schemas/sell";
import { run, serviceCtx, type ActionResult } from "./_util";

const rv = () => { revalidatePath("/sell/leads"); revalidatePath("/today"); };

export async function saveLeadAction(input: LeadInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("sell.lead", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const lead = await prisma.$transaction((tx) => saveLead(ctx, input, tx));
    rv();
    return { id: lead.id };
  });
}

export async function addLeadActivityAction(leadId: string, a: { kind: string; note: string; nextFollowUpAt?: string | null }): Promise<ActionResult<{ score: number }>> {
  return run(async () => {
    const user = await requirePermission("sell.lead", "edit");
    const score = await addLeadActivity(await serviceCtx(user), leadId, a);
    rv();
    return { score };
  });
}

export async function setLeadStageAction(leadId: string, stage: string, lostReason?: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("sell.lead", "edit");
    await setLeadStage(await serviceCtx(user), leadId, stage, lostReason);
    rv();
    return undefined;
  });
}

export async function createCustomerFromLeadAction(leadId: string, address: { line1: string; city: string; stateCode: string; pincode: string; gstin?: string }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("sell.lead", "edit");
    await requirePermission("master.customer", "create");
    const c = await createCustomerFromLead(await serviceCtx(user), leadId, address);
    rv();
    revalidatePath("/sell/customers");
    return { id: c.id };
  });
}
