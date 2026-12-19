/** "+ New" menu entries. Phase > 0 = screen ships in that phase. */
export type NewMenuItem = { label: string; module: string; href: string; phase: number; keywords?: string };

export const NEW_MENU: NewMenuItem[] = [
  { label: "Lead", module: "sell.lead", href: "/sell/leads?new=1", phase: 1, keywords: "enquiry indiamart" },
  { label: "Quotation", module: "sell.quotation", href: "/sell/quotations/new", phase: 1, keywords: "quote qtn offer machine" },
  { label: "Customer", module: "master.customer", href: "/sell/customers?new=1", phase: 1, keywords: "party gstin" },
  { label: "Item", module: "master.item", href: "/buy/items?new=1", phase: 1, keywords: "product spare hsn" },
  { label: "Vendor", module: "master.vendor", href: "/buy/vendors?new=1", phase: 1, keywords: "supplier" },
  { label: "Service call", module: "serve.call", href: "/serve/calls?new=1", phase: 2, keywords: "complaint ticket breakdown" },
  { label: "Rental contract", module: "rent.contract", href: "/rent/contracts/new", phase: 2, keywords: "hire booking machine rc" },
  { label: "Lab report", module: "serve.lab", href: "/serve/lab?new=1", phase: 2, keywords: "oil test bdv ppm tan" },
  { label: "Equipment", module: "serve.equipment", href: "/serve/equipment?new=1", phase: 2, keywords: "transformer machine qr" },
  { label: "AMC", module: "serve.amc", href: "/serve/amc?new=1", phase: 2, keywords: "annual maintenance contract" },
  { label: "Expense claim", module: "serve.expense", href: "/serve/expenses?new=1", phase: 2, keywords: "travel claim reimbursement" },
  { label: "Work order", module: "make.work-order", href: "/make/work-orders?new=1", phase: 3, keywords: "wo production job" },
  { label: "Indent", module: "buy.indent", href: "/buy/indents/new", phase: 3, keywords: "material requisition pr" },
  { label: "Purchase order", module: "buy.po", href: "/buy/purchase-orders/new", phase: 3, keywords: "po vendor" },
  { label: "GRN", module: "buy.grn", href: "/buy/grn/new", phase: 3, keywords: "goods receipt inward" },
  { label: "Purchase bill", module: "buy.bill", href: "/buy/bills/new", phase: 3, keywords: "vendor invoice" },
  { label: "Material issue", module: "buy.stock", href: "/buy/stock?new=ISSUE", phase: 3, keywords: "stock issue store" },
  { label: "Gate pass", module: "buy.stock", href: "/buy/stock?tab=gatepasses&new=GATEPASS", phase: 3, keywords: "returnable outward" },
  { label: "Test certificate", module: "make.qc", href: "/make/qc?tab=tc&new=tc", phase: 3, keywords: "tc qc inspection" },
  { label: "Receipt", module: "money.receipt", href: "/money/receipts?new=1", phase: 3, keywords: "payment received collection" },
  { label: "Vendor payment", module: "money.payment", href: "/money/payments?new=1", phase: 3, keywords: "pay vendor neft" },
  { label: "Journal voucher", module: "money.ledger", href: "/money/ledgers?tab=journal&new=1", phase: 3, keywords: "jv contra adjustment" },
  { label: "User", module: "settings.users", href: "/settings/users?new=1", phase: 0 },
];
