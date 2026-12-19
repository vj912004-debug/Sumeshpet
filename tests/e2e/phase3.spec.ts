import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "Demo@1234";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today/);
}
async function as(browser: Browser, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, email);
  return page;
}
async function pick(page: Page, combobox: string, search: string, option: RegExp) {
  await page.getByRole("combobox", { name: combobox }).click();
  await page.getByPlaceholder("Type to search…").fill(search);
  await page.getByRole("option", { name: option }).first().click();
}

test.describe.configure({ mode: "serial" });

test("make: new work order → release → six stages planned; QC cannot see job costing", async ({ browser }) => {
  test.setTimeout(120_000);
  const prod = await as(browser, "production@demo.sumesh.local");
  await expect(prod.getByTestId("desk-make")).toBeVisible();

  await prod.goto("/make/work-orders?new=1");
  const dlg = prod.getByRole("dialog", { name: "New work order" });
  await expect(dlg).toBeVisible();
  await pick(prod, "Machine", "OFP-2000-S-T", /single stage/i);
  await dlg.getByRole("button", { name: "Create draft" }).click();
  await expect(prod).toHaveURL(/\/make\/work-orders\/[a-z0-9]+$/);
  const woUrl = prod.url();
  await expect(prod.getByText("Draft").first()).toBeVisible();

  await prod.getByRole("button", { name: "Release to production" }).click();
  await expect(prod.getByText("Released").first()).toBeVisible();
  await prod.getByRole("tab", { name: /Stages/ }).click();
  await expect(prod.getByText("Fabrication (frame, vessels)")).toBeVisible();
  await expect(prod.getByText("Testing & final inspection")).toBeVisible();
  await expect(prod.getByRole("tab", { name: "Job costing" })).toBeVisible();

  // rule 8: cost is not sent to roles that may not see it
  const qc = await as(browser, "qc@demo.sumesh.local");
  await qc.goto(woUrl);
  await expect(qc.getByRole("tab", { name: /Materials/ })).toBeVisible();
  await expect(qc.getByRole("tab", { name: "Job costing" })).toHaveCount(0);
  await expect(qc.getByText("Std rate")).toHaveCount(0);
});

test("buy: a bill above the PO rate fails the 3-way match", async ({ browser }) => {
  const buy = await as(browser, "purchase@demo.sumesh.local");
  await expect(buy.getByTestId("desk-buy")).toBeVisible();
  await buy.goto("/buy/bills");
  await buy.getByText("PB/26-27/0009").first().click();
  await buy.getByRole("link", { name: /Open full page/ }).click();
  await expect(buy).toHaveURL(/\/buy\/bills\/[a-z0-9]+$/);
  await expect(buy.getByText("Mismatch").first()).toBeVisible();
  await expect(buy.getByText(/above the PO rate/).first()).toBeVisible();
});

test("money: receipt from the invoice → allocated; credit note; bank match; books balance; GST export", async ({ browser }) => {
  test.setTimeout(150_000);
  const acc = await as(browser, "accounts@demo.sumesh.local");
  await expect(acc.getByTestId("desk-money")).toBeVisible();

  // Invoice → Collection → Record receipt (pre-filled with this invoice)
  await acc.goto("/money/ageing");
  await acc.getByRole("link", { name: "TI/26-27/0291" }).first().click();
  await expect(acc).toHaveURL(/\/money\/invoices\/[a-z0-9]+$/, { timeout: 20_000 });
  await expect(acc.getByRole("heading", { name: "TI/26-27/0291" })).toBeVisible({ timeout: 15_000 });
  await acc.getByRole("tab", { name: /Dispatch/ }).click();
  await expect(acc.getByText("EWB no.").first()).toBeVisible();
  await acc.getByRole("tab", { name: /Collection/ }).click();
  await acc.getByRole("link", { name: "Record receipt" }).click();
  const rd = acc.getByRole("dialog", { name: "New receipt" });
  await expect(rd).toBeVisible();
  await rd.getByLabel("Amount received").fill("100000");
  await rd.getByLabel("Allocate to TI/26-27/0291").fill("100000");
  await rd.getByLabel("UTR / reference").fill("E2E-UTR-1");
  await rd.getByRole("button", { name: "Post receipt" }).click();
  await expect(acc).toHaveURL(/\/money\/receipts\?id=/);
  await expect(acc.getByRole("heading", { name: "Allocated to" })).toBeVisible();
  await expect(acc.getByRole("link", { name: "TI/26-27/0291" }).first()).toBeVisible();

  // Credit note against the same invoice (rate difference on one line)
  await acc.goto("/money/ageing");
  await acc.getByRole("link", { name: "TI/26-27/0291" }).first().click();
  await expect(acc).toHaveURL(/\/money\/invoices\/[a-z0-9]+$/, { timeout: 20_000 });
  await acc.getByRole("tab", { name: /Collection/ }).click();
  await acc.getByRole("button", { name: "Raise credit note" }).click();
  const cn = acc.getByRole("dialog", { name: "Raise credit note" });
  await cn.getByLabel("Reason").fill("Rate difference agreed on PLC");
  await cn.getByLabel(/Credit quantity for PLC/).fill("1");
  await cn.getByLabel(/Credit rate for PLC/).fill("5000");
  await cn.getByRole("button", { name: "Post credit note" }).click();
  await expect(acc).toHaveURL(/\/money\/credit-notes\/[a-z0-9]+$/);
  await expect(acc.getByText(/Credit note against TI\/26-27\/0291/).first()).toBeVisible();

  // Bank reconciliation: confirm the suggested match
  await acc.goto("/money/bank");
  await acc.getByRole("button", { name: /Confirm all/ }).click();
  await expect(acc.getByText(/0 suggested/)).toBeVisible();

  // Books balance and GST data exports
  await acc.goto("/money/ledgers?tab=tb");
  await expect(acc.getByText("Matched").first()).toBeVisible();
  await acc.goto("/money/gst");
  await expect(acc.getByRole("tab", { name: "GSTR-3B" })).toBeVisible();
  const xlsx = await acc.request.get(`/api/money/gst?period=${new Date().toISOString().slice(0, 7)}&format=xlsx`);
  expect(xlsx.status()).toBe(200);
  expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
});
