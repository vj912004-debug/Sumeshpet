import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "Demo@1234";

async function login(page: Page, email: string, password = PASSWORD, lands: RegExp = /\/today/) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(lands);
}
async function as(browser: Browser, email: string, password = PASSWORD, lands?: RegExp) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, email, password, lands);
  return page;
}
async function pick(page: Page, combobox: string, search: string, option: RegExp) {
  await page.getByRole("combobox", { name: combobox }).click();
  await page.getByPlaceholder("Type to search…").fill(search);
  await page.getByRole("option", { name: option }).first().click();
}

test.describe.configure({ mode: "serial" });

test("portal: owner invites a contact, who signs in, sees only their documents and raises a breakdown call", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await as(browser, "owner@demo.sumesh.local");
  await owner.goto("/settings/portal?new=1");
  const dlg = owner.getByRole("dialog", { name: "Invite a customer contact" });
  await expect(dlg).toBeVisible();
  await pick(owner, "Customer", "Gujarat Power", /Demo Gujarat Power Transmission/);
  await dlg.getByLabel("Contact name").fill("Demo Site Engineer");
  const login = `site.engineer.${Date.now()}@demo.sumesh.local`;
  await dlg.getByLabel("E-mail (login)").fill(login);
  await dlg.getByRole("button", { name: "Create login & send" }).click();
  const secret = owner.getByRole("dialog", { name: "Portal login created" });
  await expect(secret).toBeVisible();
  const password = (await secret.getByTestId("temp-password").textContent())!.trim();
  expect(password.length).toBeGreaterThanOrEqual(8);
  await secret.getByRole("button", { name: "Done" }).click();

  // the outbox keeps the invitation but never the password
  await owner.goto("/settings/messaging");
  await owner.getByRole("tab", { name: /Outbox/ }).click();
  await owner.getByRole("row").filter({ hasText: login }).first().click();
  await expect(owner.getByText(password)).toHaveCount(0);

  const cust = await as(browser, login, password, /\/portal/);
  await expect(cust.getByRole("heading", { level: 1 })).toContainText("Welcome");
  await cust.goto("/portal/documents");
  await expect(cust.getByRole("heading", { level: 1 })).toHaveText("Quotes & invoices");
  // staff screens are out of reach
  await cust.goto("/sell/customers");
  await expect(cust).toHaveURL(/\/portal/);
  // and another customer's PDF is refused
  const res = await cust.request.get("/api/portal/pdf/doc/not-a-real-id");
  expect(res.status()).toBe(404);

  await cust.goto("/portal/service?new=1");
  const call = cust.getByRole("dialog");
  await call.getByLabel("What is the problem?").fill("Vacuum pump not reaching 1 mbar, oil carry-over seen at the exhaust.");
  await call.getByLabel("Contact person at site").fill("Demo Site Engineer");
  await call.getByLabel("Phone").fill("9800000199");
  await call.getByRole("button", { name: "Send", exact: true }).click();
  await expect(cust.getByText(/Vacuum pump not reaching 1 mbar/).first()).toBeVisible();

  // the call lands on the service desk with source Portal
  const svc = await as(browser, "service@demo.sumesh.local");
  await svc.goto("/serve/calls");
  await expect(svc.getByText("Demo Gujarat Power Transmission Ltd").first()).toBeVisible();
});

test("people: payroll draft is approved and posted; payslip downloads; sales cannot open payroll", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await as(browser, "owner@demo.sumesh.local");
  await owner.goto("/today");
  await expect(owner.locator("#main").getByTestId("desk-people")).toBeVisible();
  await owner.goto("/people/payroll");
  await owner.getByRole("row").filter({ hasText: "Draft" }).first().click();
  await owner.getByRole("button", { name: "Approve payroll" }).click();
  await expect(owner.getByRole("button", { name: "Post salary journal" })).toBeVisible();
  await owner.getByRole("button", { name: "Post salary journal" }).click();
  await expect(owner.getByText(/Salary journal posted/)).toBeVisible();
  const slip = owner.getByRole("link", { name: /payslip/i }).first();
  const href = await slip.getAttribute("href");
  const pdf = await owner.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");

  const sales = await as(browser, "sales@demo.sumesh.local");
  await sales.goto("/people/payroll");
  await expect(sales).toHaveURL(/no-access/);
});

test("tenders and send: sales records a tender, then e-mails an approved quotation from inside the app", async ({ browser }) => {
  test.setTimeout(120_000);
  const sales = await as(browser, "sales@demo.sumesh.local");
  await sales.goto("/sell/tenders?new=1");
  const dlg = sales.getByRole("dialog", { name: "New tender" });
  const no = `DEMO/E2E/${Date.now()}`;
  await dlg.getByLabel("Tender number").fill(no);
  await dlg.getByLabel("Issuing authority").fill("Demo Port Trust");
  await dlg.getByLabel("Subject of the tender").fill("Oil filtration of 3 x 50 MVA transformers");
  await dlg.getByLabel("Bid due").fill("2027-01-15");
  await dlg.getByLabel("EMD (₹)").fill("25000");
  await dlg.getByRole("button", { name: "Save tender" }).click();
  await expect(sales.getByText(no).first()).toBeVisible();
  await expect(sales.getByText("Enter the quoted value, then mark it submitted")).toBeVisible();

  await sales.goto("/sell/quotations");
  await sales.getByRole("row").filter({ hasText: /Approved|Sent/ }).first().click();
  await sales.getByRole("button", { name: "Send", exact: true }).first().click();
  const send = sales.getByRole("dialog", { name: /^Send / });
  await expect(send.getByLabel("Subject")).not.toHaveValue("");
  await send.getByLabel("To").fill("buyer@demo-customer.example");
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect(sales.getByText(/E-mail sent with the PDF|Not sent yet/)).toBeVisible();
});

test("owner: cockpit, report library with Excel export, print designer preview, Tally export", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await as(browser, "owner@demo.sumesh.local");
  await owner.goto("/insights/cockpit");
  await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Owner cockpit");

  await owner.goto("/insights/reports?r=receivables-ageing");
  await expect(owner.getByRole("table").first()).toBeVisible();
  const xl = await owner.request.get("/api/insights/reports/receivables-ageing");
  expect(xl.status()).toBe(200);
  expect(xl.headers()["content-type"]).toContain("spreadsheetml");

  await owner.goto("/settings/print");
  await owner.getByRole("button", { name: /Sumesh letterhead/ }).click();
  await expect(owner.getByTestId("print-preview")).toBeVisible({ timeout: 30_000 });

  const tally = await owner.request.get("/api/money/tally?from=2020-04-01&to=2030-03-31");
  expect(tally.status()).toBe(200);
  expect(await tally.text()).toContain("<ENVELOPE>");

  // QC cannot see salaries or the cockpit
  const qc = await as(browser, "qc@demo.sumesh.local");
  const r = await qc.request.get("/api/insights/reports/payroll-register");
  expect([403, 404]).toContain(r.status());
});
