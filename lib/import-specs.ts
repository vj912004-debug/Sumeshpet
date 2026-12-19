/** Excel/CSV import definitions: target fields, header synonyms for auto-mapping, sample row. */
export type ImportField = { key: string; label: string; required?: boolean; synonyms: string[]; hint?: string };
export type ImportType = "customers" | "items" | "vendors";

export const IMPORT_SPECS: Record<ImportType, { title: string; module: string; description: string; fields: ImportField[]; sample: Record<string, string> }> = {
  customers: {
    title: "Customers", module: "master.customer",
    description: "One row per customer with its main billing address. Add more addresses or contacts afterwards.",
    fields: [
      { key: "name", label: "Customer name", required: true, synonyms: ["name", "customer", "customer name", "party", "party name", "ledger", "ledger name", "company"] },
      { key: "type", label: "Type", synonyms: ["type", "category", "customer type"], hint: "Utility, OEM, EPC, Industrial, Dealer, Other" },
      { key: "gstin", label: "GSTIN", synonyms: ["gstin", "gst", "gst no", "gstin no", "gst number", "gstin/uin"] },
      { key: "pan", label: "PAN", synonyms: ["pan", "pan no", "income tax no"] },
      { key: "line1", label: "Address", required: true, synonyms: ["address", "address 1", "address line 1", "street", "billing address"] },
      { key: "city", label: "City", required: true, synonyms: ["city", "town", "district"] },
      { key: "state", label: "State", synonyms: ["state", "state name", "state code"], hint: "Name or 2-digit GST code; taken from GSTIN when present" },
      { key: "pincode", label: "Pincode", required: true, synonyms: ["pincode", "pin", "pin code", "zip", "postal code"] },
      { key: "contactName", label: "Contact person", synonyms: ["contact", "contact person", "contact name"] },
      { key: "phone", label: "Phone", synonyms: ["phone", "mobile", "mobile no", "contact no", "telephone"] },
      { key: "email", label: "Email", synonyms: ["email", "e-mail", "email id", "mail"] },
      { key: "paymentTermsDays", label: "Payment terms (days)", synonyms: ["payment terms", "credit days", "credit period", "terms"] },
      { key: "creditLimit", label: "Credit limit", synonyms: ["credit limit", "limit"] },
      { key: "openingBalance", label: "Opening receivable", synonyms: ["opening", "opening balance", "outstanding", "balance", "closing balance"] },
    ],
    sample: { name: "Demo Power Transmission Ltd", type: "Utility", gstin: "", pan: "", line1: "Plot 12, GIDC Estate", city: "Bharuch", state: "Gujarat", pincode: "392015", contactName: "Demo Contact", phone: "9800000000", email: "demo@example.com", paymentTermsDays: "30", creditLimit: "1000000", openingBalance: "0" },
  },
  items: {
    title: "Items", module: "master.item",
    description: "Existing item codes are updated; new codes are created.",
    fields: [
      { key: "code", label: "Item code", required: true, synonyms: ["code", "item code", "sku", "part no", "part number", "item no"] },
      { key: "name", label: "Item name", required: true, synonyms: ["name", "item", "item name", "description", "product", "stock item"] },
      { key: "type", label: "Type", synonyms: ["type", "item type", "category", "group"], hint: "Finished, Option, Spare, Consumable, Bought-out, Raw, Service, Rental" },
      { key: "hsnSac", label: "HSN / SAC", required: true, synonyms: ["hsn", "hsn code", "sac", "hsn/sac", "hsn sac"] },
      { key: "gstPct", label: "GST %", required: true, synonyms: ["gst", "gst %", "gst rate", "tax", "tax rate", "igst rate", "rate of tax"] },
      { key: "uom", label: "Unit", synonyms: ["unit", "uom", "units", "unit of measure"] },
      { key: "salePrice", label: "Sale price", synonyms: ["sale price", "selling price", "rate", "price", "mrp", "sales rate"] },
      { key: "floorPrice", label: "Floor price", synonyms: ["floor", "floor price", "min price", "minimum price"] },
      { key: "standardCost", label: "Standard cost", synonyms: ["cost", "standard cost", "purchase price", "purchase rate", "std cost"] },
      { key: "capacityLph", label: "Capacity (LPH)", synonyms: ["capacity", "lph", "capacity lph"] },
      { key: "stages", label: "Stages", synonyms: ["stage", "stages"] },
      { key: "mounting", label: "Mounting", synonyms: ["mounting", "mount"] },
    ],
    sample: { code: "SP-FLT-10", name: "Filter cartridge 10 micron", type: "Spare", hsnSac: "84219900", gstPct: "18", uom: "NOS", salePrice: "1850", floorPrice: "1500", standardCost: "1100", capacityLph: "", stages: "", mounting: "" },
  },
  vendors: {
    title: "Vendors", module: "master.vendor",
    description: "One row per supplier.",
    fields: [
      { key: "name", label: "Vendor name", required: true, synonyms: ["name", "vendor", "vendor name", "supplier", "supplier name", "party", "ledger name"] },
      { key: "gstin", label: "GSTIN", synonyms: ["gstin", "gst", "gst no", "gst number"] },
      { key: "pan", label: "PAN", synonyms: ["pan", "pan no"] },
      { key: "line1", label: "Address", synonyms: ["address", "address 1", "street"] },
      { key: "city", label: "City", synonyms: ["city", "town"] },
      { key: "state", label: "State", synonyms: ["state", "state code"] },
      { key: "pincode", label: "Pincode", synonyms: ["pincode", "pin", "pin code", "zip"] },
      { key: "phone", label: "Phone", synonyms: ["phone", "mobile", "contact no"] },
      { key: "email", label: "Email", synonyms: ["email", "e-mail", "email id"] },
      { key: "paymentTermsDays", label: "Payment terms (days)", synonyms: ["payment terms", "credit days", "terms"] },
      { key: "itemsSupplied", label: "Items supplied", synonyms: ["items", "items supplied", "products", "supplies"] },
    ],
    sample: { name: "Demo Vacuum Pumps Pvt Ltd", gstin: "", pan: "", line1: "Shed 4, Industrial Area", city: "Ahmedabad", state: "Gujarat", pincode: "382445", phone: "9800000001", email: "sales@example.com", paymentTermsDays: "45", itemsSupplied: "Vacuum pumps, roots blowers" },
  },
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%/]+/g, " ").trim();

/** Auto-map file headers to target fields by synonyms. */
export function autoMap(type: ImportType, headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  const used = new Set<string>();
  for (const f of IMPORT_SPECS[type].fields) {
    const h = headers.find((x) => !used.has(x) && (norm(x) === norm(f.label) || f.synonyms.includes(norm(x))));
    if (h) { map[f.key] = h; used.add(h); }
  }
  return map;
}
