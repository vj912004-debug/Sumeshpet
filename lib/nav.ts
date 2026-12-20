/**
 * Navigation & module registry. One source of truth for the left rail,
 * the command palette and the permission matrix.
 * `phase` = the build phase where the screen goes live; earlier phases show a
 * smart empty state explaining what is coming.
 */
export type NavItem = {
  module: string; // permission module key
  label: string;
  href: string;
  phase: number;
  keywords?: string[];
};

export type NavGroup = {
  key: string;
  label: string;
  icon: string; // lucide icon name, resolved in components/shell/icons.tsx
  items: NavItem[];
};

export const NAV: NavGroup[] = [
  {
    key: "home", label: "Today", icon: "Sun",
    items: [{ module: "home", label: "Today", href: "/today", phase: 0, keywords: ["home", "dashboard", "tasks"] }],
  },
  {
    key: "sell", label: "Sell", icon: "Handshake",
    items: [
      { module: "sell.lead", label: "Leads", href: "/sell/leads", phase: 1, keywords: ["enquiry", "indiamart", "crm"] },
      { module: "sell.quotation", label: "Quotations", href: "/sell/quotations", phase: 1, keywords: ["quote", "qtn"] },
      { module: "sell.customer-po", label: "Customer POs", href: "/sell/customer-pos", phase: 1 },
      { module: "sell.proforma", label: "Proforma invoices", href: "/sell/proforma", phase: 1, keywords: ["pi"] },
      { module: "sell.sales-order", label: "Sales orders", href: "/sell/sales-orders", phase: 1, keywords: ["so"] },
      { module: "master.customer", label: "Customers", href: "/sell/customers", phase: 1, keywords: ["party", "gstin"] },
      { module: "sell.tender", label: "Tenders", href: "/sell/tenders", phase: 4, keywords: ["emd", "bank guarantee", "bg", "bid"] },
    ],
  },
  {
    key: "make", label: "Make", icon: "Factory",
    items: [
      { module: "make.work-order", label: "Work orders", href: "/make/work-orders", phase: 3, keywords: ["wo", "production"] },
      { module: "make.bom", label: "BOMs", href: "/make/boms", phase: 3 },
      { module: "make.mrp", label: "MRP / shortages", href: "/make/mrp", phase: 3 },
      { module: "make.job-card", label: "Job cards", href: "/make/job-cards", phase: 3 },
      { module: "make.qc", label: "Quality & test certs", href: "/make/qc", phase: 3 },
    ],
  },
  {
    key: "buy", label: "Buy", icon: "ShoppingCart",
    items: [
      { module: "buy.indent", label: "Indents", href: "/buy/indents", phase: 3 },
      { module: "buy.indent", label: "RFQs & quotes", href: "/buy/rfqs", phase: 3, keywords: ["rfq", "quotation", "comparison"] },
      { module: "buy.po", label: "Purchase orders", href: "/buy/purchase-orders", phase: 3, keywords: ["po", "vendor"] },
      { module: "buy.grn", label: "GRN", href: "/buy/grn", phase: 3, keywords: ["inward", "receipt"] },
      { module: "buy.bill", label: "Purchase bills", href: "/buy/bills", phase: 3 },
      { module: "buy.stock", label: "Stock", href: "/buy/stock", phase: 3, keywords: ["inventory", "store", "gate pass", "issue", "transfer"] },
      { module: "master.item", label: "Items", href: "/buy/items", phase: 1, keywords: ["product", "hsn"] },
      { module: "master.vendor", label: "Vendors", href: "/buy/vendors", phase: 1, keywords: ["supplier"] },
    ],
  },
  {
    key: "serve", label: "Serve", icon: "Wrench",
    items: [
      { module: "serve.call", label: "Service calls", href: "/serve/calls", phase: 2, keywords: ["complaint", "ticket"] },
      { module: "serve.schedule", label: "Technician schedule", href: "/serve/schedule", phase: 2 },
      { module: "serve.site-report", label: "Site reports", href: "/serve/site-reports", phase: 2 },
      { module: "serve.lab", label: "Oil lab reports", href: "/serve/lab", phase: 2, keywords: ["bdv", "ppm"] },
      { module: "serve.amc", label: "AMC contracts", href: "/serve/amc", phase: 2, keywords: ["maintenance contract", "renewal"] },
      { module: "serve.equipment", label: "Equipment & oil trends", href: "/serve/equipment", phase: 2, keywords: ["transformer", "warranty", "oil history", "qr"] },
      { module: "serve.expense", label: "Expense claims", href: "/serve/expenses", phase: 2, keywords: ["ta da", "travel"] },
    ],
  },
  {
    key: "rent", label: "Rent", icon: "Truck",
    items: [
      { module: "rent.fleet", label: "Fleet board", href: "/rent/fleet", phase: 2, keywords: ["machines", "availability"] },
      { module: "rent.booking", label: "Bookings timeline", href: "/rent/timeline", phase: 2, keywords: ["gantt"] },
      { module: "rent.contract", label: "Rental contracts", href: "/rent/contracts", phase: 2 },
      { module: "rent.billing", label: "Rental invoicing", href: "/rent/billing", phase: 2 },
    ],
  },
  {
    key: "money", label: "Money", icon: "IndianRupee",
    items: [
      { module: "money.invoice", label: "Tax invoices", href: "/money/invoices", phase: 2, keywords: ["ti", "e-invoice"] },
      { module: "money.invoice", label: "Credit notes", href: "/money/credit-notes", phase: 3, keywords: ["cn", "return"] },
      { module: "money.receipt", label: "Receipts", href: "/money/receipts", phase: 3 },
      { module: "money.receipt", label: "Receivables & ageing", href: "/money/ageing", phase: 3, keywords: ["outstanding", "overdue", "retention", "payables"] },
      { module: "money.payment", label: "Payments", href: "/money/payments", phase: 3 },
      { module: "money.ledger", label: "Ledgers & journals", href: "/money/ledgers", phase: 3, keywords: ["trial balance", "p&l", "profit", "day book", "journal"] },
      { module: "money.bank", label: "Bank reconciliation", href: "/money/bank", phase: 3 },
      { module: "money.gst", label: "GST reports", href: "/money/gst", phase: 3, keywords: ["gstr"] },
      { module: "money.ledger", label: "Tally export", href: "/money/tally", phase: 4, keywords: ["tally", "xml", "export vouchers"] },
    ],
  },
  {
    key: "people", label: "People", icon: "Users",
    items: [
      { module: "people.employee", label: "Employees", href: "/people/employees", phase: 4, keywords: ["staff", "hr"] },
      { module: "people.attendance", label: "Attendance & leave", href: "/people/attendance", phase: 4, keywords: ["leave", "holiday", "absent"] },
      { module: "people.payroll", label: "Payroll", href: "/people/payroll", phase: 4, keywords: ["salary", "payslip", "pf", "esi", "pt"] },
    ],
  },
  {
    key: "insights", label: "Insights", icon: "Gauge",
    items: [
      { module: "insights.cockpit", label: "Owner cockpit", href: "/insights/cockpit", phase: 4, keywords: ["dashboard", "kpi", "cash flow"] },
      { module: "insights.cockpit", label: "Owner briefing", href: "/insights/briefing", phase: 5, keywords: ["daily", "summary", "whatsapp", "morning", "ai"] },
      { module: "insights.reports", label: "Reports", href: "/insights/reports", phase: 4, keywords: ["report library", "scheduled reports"] },
      { module: "insights.reports", label: "Machine history", href: "/insights/machines", phase: 4, keywords: ["serial", "machine", "warranty", "history"] },
    ],
  },
  {
    key: "settings", label: "Settings", icon: "Settings",
    items: [
      { module: "settings.company", label: "Company & branches", href: "/settings/company", phase: 0 },
      { module: "settings.users", label: "Users", href: "/settings/users", phase: 0 },
      { module: "settings.roles", label: "Roles & permissions", href: "/settings/roles", phase: 0 },
      { module: "settings.number-series", label: "Number series", href: "/settings/number-series", phase: 0 },
      { module: "settings.masters", label: "Masters & GST rates", href: "/settings/masters", phase: 1, keywords: ["uom", "unit", "tax", "gst rate", "location", "terms", "price list"] },
      { module: "settings.approvals", label: "Approval rules", href: "/settings/approvals", phase: 1, keywords: ["discount", "credit limit"] },
      { module: "settings.import", label: "Import from Excel", href: "/settings/import", phase: 1, keywords: ["excel", "csv", "upload", "sterp"] },
      { module: "settings.print", label: "Print formats", href: "/settings/print", phase: 4, keywords: ["letterhead", "logo", "print designer", "pdf"] },
      { module: "settings.messaging", label: "Messaging", href: "/settings/messaging", phase: 4, keywords: ["whatsapp", "email", "templates", "sms"] },
      { module: "settings.portal", label: "Customer portal", href: "/settings/portal", phase: 4, keywords: ["portal users", "invite"] },
      { module: "settings.backup", label: "Backups", href: "/settings/backups", phase: 4, keywords: ["restore", "pg_dump"] },
      { module: "settings.audit", label: "Audit log", href: "/settings/audit", phase: 0 },
      { module: "settings.ai", label: "AI assistant", href: "/settings/ai", phase: 5, keywords: ["claude", "llm", "ai log", "conversations"] },
      { module: "home", label: "Design system", href: "/design", phase: 0, keywords: ["components", "storybook"] },
    ],
  },
];

/** The phase that is live now; screens with a higher phase show a "coming in Phase N" page. */
export const CURRENT_PHASE = 5;

export const ALL_NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.filter((i) => pathname === i.href || pathname.startsWith(i.href + "/")).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}
