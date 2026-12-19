"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission } from "../session";
import { writeAudit } from "../audit";
import { readSheet, MAX_IMPORT_ROWS } from "../import-file";
import { saveCustomer, saveItem, saveVendor } from "../services/masters";
import { BusinessError, type ServiceCtx } from "../services/types";
import { IMPORT_SPECS, type ImportType } from "@/lib/import-specs";
import { cleanMoney, customerTypeFrom, itemTypeFrom, mountingFrom, stateCodeFrom } from "@/lib/import-parse";
import { GST_STATES, validateGstin } from "@/lib/gstin";
import { isFieldHidden } from "@/lib/permissions";
import { run, serviceCtx, type ActionResult } from "./_util";
import type { CustomerInput, ItemInput, VendorInput } from "@/lib/schemas/masters";

export async function parseImportFile(form: FormData): Promise<ActionResult<{ headers: string[]; rows: Record<string, string>[]; truncated: boolean }>> {
  return run(async () => {
    const type = String(form.get("type")) as ImportType;
    const spec = IMPORT_SPECS[type];
    if (!spec) throw new BusinessError("Pick what you are importing.");
    await requirePermission(spec.module, "create");
    const file = form.get("file");
    if (!(file instanceof File)) throw new BusinessError("Choose a file.");
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new BusinessError("Upload an Excel (.xlsx) or CSV file. Old .xls files: open in Excel and Save As .xlsx.");
    if (file.size > 10 * 1024 * 1024) throw new BusinessError("The file is larger than 10 MB.");
    const { headers, rows } = await readSheet(file.name, Buffer.from(await file.arrayBuffer()));
    if (!headers.length) throw new BusinessError("No header row was found in the first sheet.");
    if (!rows.length) throw new BusinessError("The sheet has headers but no data rows.");
    return { headers, rows, truncated: rows.length >= MAX_IMPORT_ROWS };
  });
}

export type ImportRowResult = { row: number; label: string; status: "created" | "updated" | "error" | "duplicate"; message?: string };
class DryRun extends Error {}

function toCustomer(r: Record<string, string>): CustomerInput {
  const gstin = (r.gstin ?? "").trim().toUpperCase();
  const g = gstin ? validateGstin(gstin) : null;
  const stateCode = g?.valid ? g.stateCode : stateCodeFrom(r.state);
  return {
    name: r.name ?? "", type: customerTypeFrom(r.type) as CustomerInput["type"], pan: (r.pan ?? "").toUpperCase(), phone: r.phone ?? "", email: r.email ?? "",
    paymentTermsDays: Number(r.paymentTermsDays || 30), creditLimit: cleanMoney(r.creditLimit), openingBalance: cleanMoney(r.openingBalance),
    addresses: [{ label: "Head office", kind: "BOTH", gstin, line1: r.line1 ?? "", city: r.city ?? "", state: GST_STATES[stateCode] ?? "", stateCode, pincode: (r.pincode ?? "").replace(/\s/g, ""), isDefaultBilling: true, isDefaultShipping: true }],
    contacts: r.contactName ? [{ name: r.contactName, phone: r.phone ?? "", email: r.email ?? "", isPrimary: true }] : [],
  };
}

function toVendor(r: Record<string, string>): VendorInput {
  return {
    name: r.name ?? "", gstin: (r.gstin ?? "").toUpperCase(), pan: (r.pan ?? "").toUpperCase(), line1: r.line1 ?? "", city: r.city ?? "", stateCode: stateCodeFrom(r.state),
    pincode: (r.pincode ?? "").replace(/\s/g, ""), phone: r.phone ?? "", email: r.email ?? "", paymentTermsDays: Number(r.paymentTermsDays || 30), itemsSupplied: r.itemsSupplied ?? "",
  };
}

/**
 * Validate (dryRun) or import mapped rows. Each row runs in its own
 * transaction through the same services as the forms, so the same rules
 * (GSTIN checksum, duplicates, codes) apply. Dry runs roll every row back.
 */
export async function runImport(type: ImportType, rows: Record<string, string>[], mapping: Record<string, string>, opts: { dryRun: boolean; importDuplicates: boolean }): Promise<ActionResult<{ results: ImportRowResult[] }>> {
  return run(async () => {
    const spec = IMPORT_SPECS[type];
    if (!spec) throw new BusinessError("Unknown import type.");
    const user = await requirePermission(spec.module, "create");
    if (type === "items") await requirePermission(spec.module, "edit");
    const missing = spec.fields.filter((f) => f.required && !mapping[f.key]);
    if (missing.length) throw new BusinessError(`Map these required columns first: ${missing.map((m) => m.label).join(", ")}.`);
    if (rows.length > MAX_IMPORT_ROWS) throw new BusinessError(`At most ${MAX_IMPORT_ROWS} rows per import.`);
    const ctx: ServiceCtx = await serviceCtx(user);
    const canSeeCost = !isFieldHidden(user.permissions, "Item", "standardCost");

    const [taxRates, uoms] = type === "items"
      ? await Promise.all([prisma.taxRate.findMany({ where: { companyId: ctx.companyId, isActive: true } }), prisma.uom.findMany({ where: { companyId: ctx.companyId, isActive: true } })])
      : [[], []];

    const results: ImportRowResult[] = [];
    for (let i = 0; i < rows.length; i++) {
      const src = rows[i]!;
      const r: Record<string, string> = {};
      for (const [k, header] of Object.entries(mapping)) if (header) r[k] = (src[header] ?? "").trim();
      const label = r.code ? `${r.code} · ${r.name ?? ""}` : (r.name ?? `Row ${i + 2}`);
      try {
        let status: ImportRowResult["status"] = "created";
        await prisma.$transaction(async (tx) => {
          if (type === "customers") await saveCustomer(ctx, { ...toCustomer(r), confirmDuplicate: opts.importDuplicates }, tx);
          else if (type === "vendors") await saveVendor(ctx, { ...toVendor(r), confirmDuplicate: opts.importDuplicates }, tx);
          else {
            const pct = Number((r.gstPct ?? "").replace("%", ""));
            const tax = taxRates.find((t) => Number(t.ratePct) === pct);
            if (!tax) throw new BusinessError(`No GST rate of ${r.gstPct || "—"}% is set up.`);
            const uom = uoms.find((u) => u.code.toLowerCase() === (r.uom || "NOS").toLowerCase()) ?? uoms.find((u) => u.code === "NOS");
            if (!uom) throw new BusinessError(`Unit "${r.uom}" is not set up.`);
            const existing = await tx.item.findFirst({ where: { companyId: ctx.companyId, code: (r.code ?? "").toUpperCase() }, include: { prices: true } });
            if (existing) status = "updated";
            const input: ItemInput = {
              id: existing?.id, code: r.code ?? "", name: r.name ?? "", description: existing?.description ?? "", type: itemTypeFrom(r.type) as ItemInput["type"], hsnSac: (r.hsnSac ?? "").replace(/\s/g, ""),
              taxRateId: tax.id, uomId: uom.id, salePrice: cleanMoney(r.salePrice), floorPrice: cleanMoney(r.floorPrice),
              standardCost: mapping.standardCost ? cleanMoney(r.standardCost) : (existing?.standardCost.toString() ?? "0"),
              capacityLph: r.capacityLph ? Number(r.capacityLph) : (existing?.capacityLph ?? ""), stages: r.stages ? Number(String(r.stages).replace(/\D/g, "")) : (existing?.stages ?? ""),
              mounting: mountingFrom(r.mounting) || existing?.mounting || "", isConfigurable: existing?.isConfigurable ?? false, optionGroup: existing?.optionGroup ?? "", prices: {},
            };
            await saveItem(ctx, input, tx, { canSeeCost });
          }
          if (opts.dryRun) throw new DryRun();
        }, { timeout: 15000 });
        results.push({ row: i + 2, label, status });
      } catch (e) {
        if (e instanceof DryRun) { results.push({ row: i + 2, label, status: type === "items" && (await prisma.item.count({ where: { companyId: ctx.companyId, code: (r.code ?? "").toUpperCase() } })) ? "updated" : "created" }); continue; }
        if (e instanceof BusinessError) {
          if (e.warnings?.length) results.push({ row: i + 2, label, status: "duplicate", message: `Similar to ${e.warnings.join(", ")}` });
          else results.push({ row: i + 2, label, status: "error", message: e.fieldErrors ? `${e.message} ${Object.entries(e.fieldErrors).map(([k, v]) => `${k.replace(/^addresses\.0\./, "")}: ${v}`).join("; ")}` : e.message });
        } else if (e && typeof e === "object" && "issues" in e) {
          results.push({ row: i + 2, label, status: "error", message: (e as { issues: { path: (string | number)[]; message: string }[] }).issues.map((x) => `${x.path.filter((p) => typeof p === "string" && p !== "addresses").join(".")}: ${x.message}`).join("; ") });
        } else {
          results.push({ row: i + 2, label, status: "error", message: "Could not save this row." });
        }
      }
    }
    if (!opts.dryRun) {
      const created = results.filter((r) => r.status === "created" || r.status === "updated").length;
      await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "import", entity: spec.title, entityId: "bulk", label: `${created} of ${rows.length} rows imported`, after: { created, total: rows.length } });
      revalidatePath(type === "customers" ? "/sell/customers" : type === "items" ? "/buy/items" : "/buy/vendors");
    }
    return { results };
  });
}
