/** Excel/CSV import definitions: target fields, header synonyms for auto-mapping, sample row. */
export type ImportField = { key: string; label: string; required?: boolean; synonyms: string[]; hint?: string };
export type ImportType = "customers" | "items" | "vendors" | "openingStock" | "receivables" | "payables" | "employees";

export const IMPORT_SPECS: Record<ImportType, { title: string; module: string; description: string; fields: ImportField[]; sample: Record<string, string> }> = {
  customers: {
    title: "Customers", module: "master.customer",
    description: "One row per customer with its main billing address. Add more addresses or contacts afterwards.",
    fields: [
      { key: "name", label: "Customer name", required: true, synonyms: ["name", "customer", "customer name", "party", "party name", "ledger", "ledger name", "company", "party name", "account name", "a c name", "customer code name"] },
      { key: "type", label: "Type", synonyms: ["type", "category", "customer type"], hint: "Utility, OEM, EPC, Industrial, Dealer, Other" },
      { key: "gstin", label: "GSTIN", synonyms: ["gstin", "gst", "gst no", "gstin no", "gst number", "gstin/uin", "gst no.", "gstin no.", "party gstin"] },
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
      { key: "code", label: "Item code", required: true, synonyms: ["code", "item code", "sku", "part no", "part number", "item no", "item code.", "material code", "mat code"] },
      { key: "name", label: "Item name", required: true, synonyms: ["name", "item", "item name", "description", "product", "stock item", "item description", "material name", "material description"] },
      { key: "type", label: "Type", synonyms: ["type", "item type", "category", "group"], hint: "Finished, Option, Spare, Consumable, Bought-out, Raw, Service, Rental" },
      { key: "hsnSac", label: "HSN / SAC", required: true, synonyms: ["hsn", "hsn code", "sac", "hsn/sac", "hsn sac", "hsn code.", "hsn no", "hsn no."] },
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
  openingStock: {
    title: "Opening stock", module: "buy.stock",
    description: "Closing stock from STERP as opening stock: one row per item and store. Quantities are added by a stock adjustment at the given rate.",
    fields: [
      { key: "code", label: "Item code", required: true, synonyms: ["code", "item code", "item code.", "part no", "material code", "sku"] },
      { key: "location", label: "Store / location", synonyms: ["location", "store", "godown", "warehouse", "store name", "godown name"], hint: "Location code or name; the main store when blank" },
      { key: "qty", label: "Quantity", required: true, synonyms: ["qty", "quantity", "closing qty", "closing quantity", "balance qty", "stock qty", "cl qty"] },
      { key: "rate", label: "Rate", synonyms: ["rate", "avg rate", "average rate", "closing rate", "valuation rate", "cost"] },
      { key: "value", label: "Value", synonyms: ["value", "amount", "closing value", "stock value", "cl value"], hint: "Used to work out the rate when the rate is blank" },
    ],
    sample: { code: "SP-FLT-01", location: "MAIN", qty: "40", rate: "1100", value: "44000" },
  },
  receivables: {
    title: "Outstanding receivables", module: "money.receipt",
    description: "Bill-wise outstanding from STERP. Each row becomes an opening bill that ages, can receive payments and posts to the customer's ledger.",
    fields: [
      { key: "party", label: "Customer name", required: true, synonyms: ["party", "party name", "customer", "customer name", "ledger name", "name", "account name"] },
      { key: "billNo", label: "Bill no.", required: true, synonyms: ["bill no", "bill no.", "invoice no", "invoice no.", "inv no", "ref no", "reference", "voucher no", "vch no"] },
      { key: "billDate", label: "Bill date", required: true, synonyms: ["bill date", "invoice date", "date", "inv date", "vch date"] },
      { key: "dueDate", label: "Due date", synonyms: ["due date", "due on", "due"] },
      { key: "amount", label: "Pending amount", required: true, synonyms: ["pending amount", "pending", "balance", "outstanding", "amount", "balance amount", "closing balance", "pending amt"] },
      { key: "drCr", label: "Dr / Cr", synonyms: ["dr/cr", "dr cr", "type", "drcr"], hint: "Cr rows (advances) are imported as negative" },
    ],
    sample: { party: "Demo Power Transmission Ltd", billNo: "INV/2025/1182", billDate: "15-02-2026", dueDate: "17-03-2026", amount: "245000", drCr: "Dr" },
  },
  payables: {
    title: "Outstanding payables", module: "money.payment",
    description: "Bill-wise vendor outstanding from STERP. Each row becomes an opening bill that ages and can be paid.",
    fields: [
      { key: "party", label: "Vendor name", required: true, synonyms: ["party", "party name", "vendor", "vendor name", "supplier", "supplier name", "ledger name", "name"] },
      { key: "billNo", label: "Bill no.", required: true, synonyms: ["bill no", "bill no.", "invoice no", "supplier invoice no", "ref no", "reference", "vch no"] },
      { key: "billDate", label: "Bill date", required: true, synonyms: ["bill date", "invoice date", "date"] },
      { key: "dueDate", label: "Due date", synonyms: ["due date", "due on", "due"] },
      { key: "amount", label: "Pending amount", required: true, synonyms: ["pending amount", "pending", "balance", "outstanding", "amount", "closing balance"] },
      { key: "drCr", label: "Dr / Cr", synonyms: ["dr/cr", "dr cr", "type"], hint: "Dr rows (advances paid) are imported as negative" },
    ],
    sample: { party: "Demo Vacuum Pumps Pvt Ltd", billNo: "VP/889", billDate: "02-03-2026", dueDate: "16-04-2026", amount: "88500", drCr: "Cr" },
  },
  employees: {
    title: "Employees", module: "people.employee",
    description: "One row per employee with the monthly salary structure. Existing codes are updated.",
    fields: [
      { key: "code", label: "Employee code", required: true, synonyms: ["code", "emp code", "employee code", "emp no", "employee no", "id"] },
      { key: "name", label: "Name", required: true, synonyms: ["name", "employee name", "emp name"] },
      { key: "designation", label: "Designation", required: true, synonyms: ["designation", "post", "role", "title"] },
      { key: "department", label: "Department", required: true, synonyms: ["department", "dept", "division"], hint: "Production, Service, Rental, Stores, Purchase, Sales, Accounts, Admin" },
      { key: "joinDate", label: "Date of joining", required: true, synonyms: ["doj", "date of joining", "joining date", "join date"] },
      { key: "phone", label: "Mobile", synonyms: ["mobile", "phone", "mobile no", "contact"] },
      { key: "pan", label: "PAN", synonyms: ["pan", "pan no"] },
      { key: "uan", label: "UAN", synonyms: ["uan", "uan no", "pf no", "pf number"] },
      { key: "esicNo", label: "ESIC no.", synonyms: ["esic", "esic no", "esi no", "ip number"] },
      { key: "bankAccount", label: "Bank account", synonyms: ["bank account", "account no", "a/c no", "bank a/c"] },
      { key: "ifsc", label: "IFSC", synonyms: ["ifsc", "ifsc code"] },
      { key: "basic", label: "Basic", required: true, synonyms: ["basic", "basic salary", "basic pay"] },
      { key: "hra", label: "HRA", synonyms: ["hra", "house rent allowance"] },
      { key: "conveyance", label: "Conveyance", synonyms: ["conveyance", "conveyance allowance", "transport allowance"] },
      { key: "specialAllowance", label: "Special allowance", synonyms: ["special allowance", "special", "other allowance"] },
      { key: "siteAllowanceRate", label: "Site allowance / day", synonyms: ["site allowance", "site allowance per day", "da per day", "field allowance"] },
    ],
    sample: { code: "E101", name: "Demo Employee", designation: "Fitter", department: "Production", joinDate: "01-06-2022", phone: "9800000002", pan: "", uan: "", esicNo: "", bankAccount: "", ifsc: "", basic: "14000", hra: "5600", conveyance: "1600", specialAllowance: "2000", siteAllowanceRate: "0" },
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

/**
 * Guess what a STERP (or any) export contains from its headers: the type whose
 * required fields are best covered. Returns null when nothing fits.
 */
export function detectImportType(headers: string[], allowed: ImportType[] = Object.keys(IMPORT_SPECS) as ImportType[]): ImportType | null {
  let best: { t: ImportType; score: number } | null = null;
  for (const t of allowed) {
    const spec = IMPORT_SPECS[t];
    const map = autoMap(t, headers);
    const req = spec.fields.filter((f) => f.required);
    if (!req.every((f) => map[f.key])) continue;
    const score = Object.keys(map).length / spec.fields.length + req.length * 0.1;
    if (!best || score > best.score) best = { t, score };
  }
  return best?.t ?? null;
}
