import { addDays, addMonths, todayIst } from "@/lib/dates";
import type { ContractEditorData } from "@/server/queries/rent";
import type { ContractInput } from "@/lib/schemas/rent";

/** A new draft, prefilled from the fleet board / availability checker / customer. */
export function blankContract(data: ContractEditorData, o: { machineId?: string; from?: string; to?: string; customerId?: string }): ContractInput {
  const start = o.from ?? addDays(todayIst(), 2);
  const end = o.to ?? addDays(addMonths(start, 1), -1);
  const m = o.machineId ? data.machines.find((x) => x.id === o.machineId) : undefined;
  return {
    docDate: todayIst(), customerId: o.customerId ?? "", billingAddressId: "", siteAddressId: "", contactId: "", customerPoNo: "", customerPoDate: "", startDate: start, endDate: end,
    billingBasis: "MONTH", minDays: m?.rateCard?.minDays ?? 30, depositAmount: m?.rateCard?.depositAmount ?? "0", transportCharges: "0", transportCost: "0", operatorRequired: false, operatorDayRate: m?.rateCard?.operatorDayRate ?? "0",
    terms: data.defaultTerms, notes: "", sourceQuoteId: null,
    lines: [{ machineId: m?.id ?? "", rate: m?.rateCard?.monthRate ?? "0", description: m ? m.itemName.replace(/\s*\(per (month|day|week)\)/i, "") : "" }],
  };
}
