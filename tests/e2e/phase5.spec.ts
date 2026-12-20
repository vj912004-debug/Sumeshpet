import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Phase 5 — AI. The e2e server runs with AI_PROVIDER=sandbox, so answers are
 * deterministic and no network call leaves the machine.
 */
const PASSWORD = "Demo@1234";

async function as(browser: Browser, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today/);
  return page;
}
async function ask(page: Page, text: string) {
  const before = await page.getByTestId("ai-answer").count();
  await page.getByLabel("Message the assistant").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  const answer = page.getByTestId("ai-answer").nth(before);
  await expect(answer).not.toContainText("Thinking…", { timeout: 20_000 });
  return answer;
}

/** A minimal uncompressed PDF with one text line per BT…ET block. */
function textPdf(lines: string[]) {
  const content = lines.map((l, i) => `BT /F1 10 Tf 40 ${800 - i * 16} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\ntrailer<<>>\n%%EOF`, "latin1");
}

test.describe.configure({ mode: "serial" });

test("assistant answers a fleet question and drafts a quotation in Hindi", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await as(browser, "sales@demo.sumesh.local");
  await page.getByRole("button", { name: "Open assistant" }).click();
  const panel = page.getByRole("dialog", { name: "Assistant" });
  await expect(panel).toBeVisible();

  const a1 = await ask(page, "Which machines are free next week?");
  await expect(a1).toContainText(/machines are free from \d{4}-\d{2}-\d{2}/);
  await expect(panel.getByTestId("ai-provider")).toHaveText("Offline sandbox");

  const a2 = await ask(page, "Demo Steel Works के लिए ६००० एलपीएच डबल स्टेज प्लांट का कोटेशन बनाओ");
  await expect(a2).toContainText("ड्राफ्ट कोटेशन");
  const draft = a2.getByRole("link", { name: /Quotation QTN\// });
  await expect(draft).toContainText("AI draft · review");
  await draft.click();
  await expect(page).toHaveURL(/\/sell\/quotations\/[\w-]+$/);
  await expect(page.getByText("AI draft", { exact: true })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
});

test("assistant respects permissions: sales cannot see receivables", async ({ browser }) => {
  const page = await as(browser, "sales@demo.sumesh.local");
  await page.keyboard.press("Alt+a");
  const a = await ask(page, "How much does Demo Gujarat Power owe us?");
  await expect(a).toContainText("Your role does not have access");
  await expect(a).toContainText("no access");
});

test("command palette hands a question to the assistant", async ({ browser }) => {
  const page = await as(browser, "owner@demo.sumesh.local");
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/or type a command/).fill("Which rentals are overdue for return?");
  await page.getByRole("option", { name: /Ask the assistant/ }).click();
  const panel = page.getByRole("dialog", { name: "Assistant" });
  await expect(panel.getByTestId("ai-answer").first()).not.toContainText("Thinking…", { timeout: 20_000 });
  await expect(panel.getByTestId("ai-answer").first()).toContainText(/overdue|No rental/i);
});

test("vendor bill scan fills a draft purchase bill for review", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await as(browser, "purchase@demo.sumesh.local");
  await page.goto("/buy/bills?scan=1");
  const dlg = page.getByRole("dialog", { name: "Scan a vendor bill" });
  await expect(dlg).toBeVisible();
  const inv = `DVP/E2E/${Date.now().toString().slice(-6)}`;
  await dlg.getByTestId("scan-file").setInputFiles({
    name: "demo-vacuum-bill.pdf", mimeType: "application/pdf",
    buffer: textPdf(["Demo Vacuum Pumps Pvt Ltd", "GSTIN: 24AAHCD7007M1ZK", "Tax Invoice", `Invoice No: ${inv}`, "Invoice Date: 15/12/2026", "1. Roots vacuum booster pump 84141090 1 NOS 185000.00 18%", "Grand Total 218300.00"]),
  });
  await expect(dlg.getByTestId("scan-review")).toBeVisible({ timeout: 20_000 });
  await expect(dlg.getByRole("combobox", { name: "Vendor" })).toHaveText(/Demo Vacuum Pumps/);
  await expect(dlg.getByLabel("Vendor invoice no.")).toHaveValue(inv);
  await expect(dlg.getByLabel("Invoice date")).toHaveValue("2026-12-15");
  await expect(dlg.getByText(/Matched item: BO-PUMP-ROOTS/)).toBeVisible();
  await dlg.getByTestId("scan-create").click();
  await expect(page).toHaveURL(/\/buy\/bills\/[\w-]+\/edit$/);
  await page.goto(page.url().replace(/\/edit$/, ""));
  await expect(page.getByText("AI draft", { exact: true })).toBeVisible();
  await expect(page.getByText(inv).first()).toBeVisible();
});

test("enquiry e-mail becomes a draft quotation", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await as(browser, "sales@demo.sumesh.local");
  await page.goto("/sell/quotations?enquiry=1");
  const dlg = page.getByRole("dialog", { name: "Draft a quotation from an enquiry" });
  await dlg.getByLabel("Enquiry e-mail").fill("Dear Sir,\nPlease send your best offer for a 3000 LPH double stage transformer oil filtration plant, trolley mounted, with online moisture sensor.\nRegards,\nR. Demo\nDemo Steel Works Ltd");
  await dlg.getByTestId("enquiry-draft").click();
  await expect(dlg.getByTestId("enquiry-done")).toContainText(/Draft QTN\/.+ for Demo Steel Works Ltd/, { timeout: 20_000 });
  await expect(dlg.getByText("Mounting")).toHaveCount(0);
  await dlg.getByTestId("enquiry-open").click();
  await expect(page).toHaveURL(/\/sell\/quotations\/[\w-]+$/);
  await expect(page.getByText("AI draft", { exact: true })).toBeVisible();
});

test("owner briefing page shows today's figures; settings show the AI log", async ({ browser }) => {
  const page = await as(browser, "owner@demo.sumesh.local");
  await page.goto("/insights/briefing");
  await expect(page.locator("#main").getByTestId("briefing-text")).toContainText("owner briefing for");
  await expect(page.locator("#main").getByTestId("briefing-text")).toContainText("Fleet:");
  await page.getByLabel("Recipients").fill("owner@demo.sumesh.local, not-an-address");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Not an e-mail or mobile number: not-an-address/).first()).toBeVisible();

  await page.goto("/settings/ai");
  await expect(page.getByTestId("ai-config")).toContainText("offline sandbox", { ignoreCase: true });
  await expect(page.getByText("DENIED").first()).toBeVisible();
  await expect(page.getByText("draft_quotation").first()).toBeVisible();
});

test("only the owner sees AI settings", async ({ browser }) => {
  const page = await as(browser, "accounts@demo.sumesh.local");
  await page.goto("/settings/ai");
  await expect(page).toHaveURL(/\/no-access\?m=settings\.ai/);
});
