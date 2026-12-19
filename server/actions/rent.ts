"use server";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { requirePermission } from "../session";
import { isFieldHidden } from "@/lib/permissions";
import { saveMachine, setMachineActive, saveRateCard, openMaintenance, closeMaintenance, cancelMaintenance } from "../services/fleet";
import { saveContract, contractFromQuote, confirmContract, cancelContract, dispatchMachines, returnMachines, extendContract, recordDeposit, waiveDamage, closeContract } from "../services/rentals";
import { generateRun, postDrafts, previewRun, type RunPreviewRow } from "../services/rental-billing";
import type { MachineInput, RateCardInput, ContractInput, DispatchInput, ReturnInput, maintenanceSchema, closeMaintenanceSchema, extendSchema, depositSchema } from "@/lib/schemas/rent";
import { run, serviceCtx, type ActionResult } from "./_util";

const FLEET = "/rent/fleet";
const contractPath = (id: string) => `/rent/contracts/${id}`;
function refresh(...paths: string[]) { for (const p of ["/rent/fleet", "/rent/timeline", "/rent/contracts", "/today", ...paths]) revalidatePath(p); }

// ── Fleet ─────────────────────────────────────────────────────

export async function saveMachineAction(input: MachineInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("rent.fleet", input.id ? "edit" : "create");
    const m = await saveMachine(await serviceCtx(user), input, { canSeeCost: !isFieldHidden(user.permissions, "RentalMachine", "purchaseCost") });
    refresh();
    return { id: m.id };
  });
}

export async function setMachineActiveAction(id: string, isActive: boolean): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("rent.fleet", "edit");
    await setMachineActive(await serviceCtx(user), id, isActive);
    refresh();
    return undefined;
  });
}

export async function saveRateCardAction(input: RateCardInput): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("rent.fleet", "edit");
    await saveRateCard(await serviceCtx(user), input);
    revalidatePath(FLEET);
    return undefined;
  });
}

export async function openMaintenanceAction(input: z.input<typeof maintenanceSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("rent.fleet", "edit");
    const j = await openMaintenance(await serviceCtx(user), input);
    refresh();
    return { id: j.id };
  });
}

export async function closeMaintenanceAction(jobId: string, input: z.input<typeof closeMaintenanceSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("rent.fleet", "edit");
    const hideCost = isFieldHidden(user.permissions, "MaintenanceJob", "cost");
    await closeMaintenance(await serviceCtx(user), jobId, hideCost ? { ...input, labourCost: undefined, otherCost: undefined, spares: [] } : input);
    refresh();
    return undefined;
  });
}

export async function cancelMaintenanceAction(jobId: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("rent.fleet", "edit");
    await cancelMaintenance(await serviceCtx(user), jobId);
    refresh();
    return undefined;
  });
}

// ── Contracts ─────────────────────────────────────────────────

export async function saveContractAction(input: ContractInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("rent.contract", input.id ? "edit" : "create");
    const c = await saveContract(await serviceCtx(user), input);
    refresh(contractPath(c.id));
    return { id: c.id };
  });
}

export async function contractFromQuoteAction(quoteId: string): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("rent.contract", "create");
    const c = await contractFromQuote(await serviceCtx(user), quoteId);
    refresh(contractPath(c.id), `/sell/quotations/${quoteId}`);
    return { id: c.id };
  });
}

type ContractOp =
  | { op: "confirm" }
  | { op: "cancel"; reason: string }
  | { op: "close" }
  | { op: "dispatch"; input: DispatchInput }
  | { op: "return"; input: ReturnInput }
  | { op: "extend"; input: z.input<typeof extendSchema> }
  | { op: "deposit"; input: z.input<typeof depositSchema> }
  | { op: "waiveDamage"; damageId: string };

const OP_ACTION = { confirm: "approve", cancel: "cancel", close: "edit", dispatch: "edit", return: "edit", extend: "edit", deposit: "edit", waiveDamage: "approve" } as const;

export async function contractAction(id: string, a: ContractOp): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("rent.contract", OP_ACTION[a.op]);
    const ctx = await serviceCtx(user);
    switch (a.op) {
      case "confirm": await confirmContract(ctx, id); break;
      case "cancel": await cancelContract(ctx, id, a.reason); break;
      case "close": await closeContract(ctx, id); break;
      case "dispatch": await dispatchMachines(ctx, id, a.input); break;
      case "return": await returnMachines(ctx, id, a.input); break;
      case "extend": await extendContract(ctx, id, a.input); break;
      case "deposit": await recordDeposit(ctx, id, a.input); break;
      case "waiveDamage": await waiveDamage(ctx, a.damageId); break;
    }
    refresh(contractPath(id));
    return undefined;
  });
}

// ── Billing ───────────────────────────────────────────────────

export async function previewRunAction(periodFrom: string, periodTo: string): Promise<ActionResult<RunPreviewRow[]>> {
  return run(async () => {
    const user = await requirePermission("rent.billing", "view");
    return previewRun(user.companyId, periodFrom, periodTo);
  });
}

export async function generateRunAction(periodFrom: string, periodTo: string, contractIds?: string[]): Promise<ActionResult<Awaited<ReturnType<typeof generateRun>>>> {
  return run(async () => {
    const user = await requirePermission("rent.billing", "create");
    const r = await generateRun(await serviceCtx(user), { periodFrom, periodTo, contractIds, trigger: "MANUAL" });
    refresh("/rent/billing", "/money/invoices");
    return r;
  });
}

export async function postDraftsAction(ids: string[]): Promise<ActionResult<Awaited<ReturnType<typeof postDrafts>>>> {
  return run(async () => {
    const user = await requirePermission("rent.billing", "approve");
    const r = await postDrafts(await serviceCtx(user), ids);
    refresh("/rent/billing", "/money/invoices");
    return r;
  });
}
