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

test.describe.configure({ mode: "serial" });

test("sell flow: quote with discount → owner approval → proforma → sales order", async ({ browser }) => {
  test.setTimeout(120_000);
  const sales = await as(browser, "sales@demo.sumesh.local");

  // Customer → New quotation (customer, addresses and terms are pre-filled)
  await sales.goto("/sell/customers");
  await sales.getByText("Demo Steel Works Ltd").first().click();
  await sales.getByRole("link", { name: "New quotation" }).click();
  await expect(sales.getByRole("heading", { name: "New quotation" })).toBeVisible();
  await expect(sales.getByRole("combobox", { name: "Customer" })).toContainText("Demo Steel Works Ltd");
  await expect(sales.getByText("CGST + SGST").first()).toBeVisible(); // Gujarat → Gujarat

  // Pick an item from the catalogue; rate, HSN and GST come from the item master
  await sales.getByRole("combobox", { name: "Item for line 1" }).click();
  await sales.getByPlaceholder("Type to search…").fill("OFP-2000-S-T");
  await sales.getByRole("option", { name: /2,000 LPH, single stage, trolley/ }).click();
  await expect(sales.getByLabel("HSN line 1")).toHaveValue("84212900");
  await sales.getByLabel("Discount line 1").fill("9");
  await sales.getByLabel("Subject").fill("E2E offer for 2000 LPH plant");
  await sales.getByRole("button", { name: "Save & submit" }).click();

  // 9% > 7.5% limit → waits for the owner
  await expect(sales).toHaveURL(/\/sell\/quotations\/[a-z0-9]+$/);
  await expect(sales.getByText("Pending approval").first()).toBeVisible();
  await expect(sales.getByText(/Waiting for the owner to approve/)).toBeVisible();
  // cost and margin never reach a sales user
  await expect(sales.getByText(/Est\. margin/)).toHaveCount(0);
  const quoteUrl = sales.url();
  const quoteNo = (await sales.locator("h1").first().textContent())!.trim();

  // Owner sees it on Today and approves
  const owner = await as(browser, "owner@demo.sumesh.local");
  await expect(owner.getByText(quoteNo).first()).toBeVisible();
  await owner.goto(quoteUrl);
  await expect(owner.getByText(/Est\. margin/)).toBeVisible();
  await owner.getByRole("button", { name: "Approve" }).first().click();
  await owner.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(owner.getByText("Approved").first()).toBeVisible();

  // Sales converts to a proforma (draft opens pre-filled), submits, then to a sales order
  await sales.reload();
  await expect(sales.getByText("Approved").first()).toBeVisible();
  await sales.getByRole("button", { name: "Convert to proforma" }).first().click();
  await sales.getByRole("dialog").getByRole("button", { name: "Create draft" }).click();
  await expect(sales).toHaveURL(/\/sell\/proforma\/[a-z0-9]+\/edit$/);
  await expect(sales.getByText("Lines linked to source document")).toBeVisible();
  await sales.getByRole("button", { name: "Save & submit" }).click();
  await expect(sales).toHaveURL(/\/sell\/proforma\/[a-z0-9]+$/);
  await expect(sales.getByRole("navigation", { name: "Document chain" }).getByText(quoteNo)).toBeVisible();
  // the 9% discount carries over, so the proforma's own discount rule asks the owner again
  await expect(sales.getByText("Pending approval").first()).toBeVisible();
  await owner.goto(sales.url());
  await owner.getByRole("button", { name: "Approve" }).first().click();
  await owner.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(owner.getByText("Approved").first()).toBeVisible();
  await sales.reload();

  await sales.getByRole("button", { name: "Convert to sales order" }).first().click();
  await sales.getByRole("dialog").getByRole("button", { name: "Create draft" }).click();
  await expect(sales).toHaveURL(/\/sell\/sales-orders\/[a-z0-9]+\/edit$/);
  await sales.getByLabel("Customer PO no.").fill("E2E-PO-001");
  await sales.getByRole("button", { name: "Save & submit" }).click();
  await expect(sales).toHaveURL(/\/sell\/sales-orders\/[a-z0-9]+$/);
  await expect(sales.getByText("Confirmed").first()).toBeVisible();

  // The chain shows every document; the quote can no longer be converted again
  const chain = sales.getByRole("navigation", { name: "Document chain" });
  await expect(chain.getByRole("link")).toHaveCount(3);
  await sales.goto(quoteUrl);
  await expect(sales.getByText("Converted").first()).toBeVisible();
  await expect(sales.getByRole("button", { name: /Convert to/ })).toHaveCount(0);

  // PDF renders
  const pdf = await sales.request.get(`/api/docs/${quoteUrl.split("/").pop()}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
});

test("customer master: GSTIN checksum is validated and state is filled from it", async ({ page }) => {
  await login(page, "sales@demo.sumesh.local");
  await page.goto("/sell/customers?new=1");
  const gstin = page.getByLabel("GSTIN").first();
  await gstin.fill("24AABCD1001F1Z0");
  await page.getByLabel("Address", { exact: true }).first().click();
  await expect(page.getByText(/checksum does not match/)).toBeVisible();
  await gstin.fill("27AACCD2002G1ZB");
  await page.getByLabel("Address", { exact: true }).first().click();
  await expect(page.getByText(/Valid · Maharashtra/)).toBeVisible();
});

test("cost fields are removed for sales on the items screen", async ({ page }) => {
  await login(page, "sales@demo.sumesh.local");
  await page.goto("/buy/items");
  await expect(page.getByRole("columnheader", { name: "Sale price" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Std cost" })).toHaveCount(0);
  const html = await (await page.request.get("/buy/items")).text();
  expect(html).not.toContain("standardCost\\\":\\\"");
});
