import { devices, expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "Demo@1234";

async function login(page: Page, email: string, next = "/today") {
  await page.goto(next === "/today" ? "/login" : `/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/(today|tech)/);
}
async function as(browser: Browser, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, email);
  return page;
}
/** yyyy-mm-dd in IST, `n` days from today. */
function istDay(n: number) {
  const d = new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000);
  return d.toISOString().slice(0, 10);
}
async function pick(page: Page, combobox: string, search: string, option: RegExp) {
  await page.getByRole("combobox", { name: combobox }).click();
  await page.getByPlaceholder("Type to search…").fill(search);
  await page.getByRole("option", { name: option }).first().click();
}

test.describe.configure({ mode: "serial" });

test("rent flow: clash shows next free date → book a free machine → confirm → dispatch with checklist", async ({ browser }) => {
  test.setTimeout(120_000);
  const rent = await as(browser, "rental@demo.sumesh.local");
  await expect(rent.getByTestId("desk-rent")).toBeVisible();

  await rent.goto("/rent/contracts/new");
  await expect(rent.getByRole("heading", { name: "New rental contract" })).toBeVisible();
  await pick(rent, "Customer", "Steel Works", /Demo Steel Works Ltd/);
  await rent.getByLabel("Start (planned dispatch)").fill(istDay(10));
  await rent.getByRole("button", { name: "1m" }).click();

  // SP-RF-2102 is booked from three days out for two months (seed) → clash with the next free date
  await pick(rent, "Machine 1", "SP-RF-2102", /SP-RF-2102/);
  const clash = rent.getByRole("alert").filter({ hasText: "already booked" });
  await expect(clash).toBeVisible();
  await expect(clash).toContainText("Next free from");

  // A free machine clears it
  await pick(rent, "Machine 1", "SP-RF-2105", /SP-RF-2105/);
  await expect(rent.getByText("Free for these dates")).toBeVisible();
  await rent.getByRole("button", { name: /Save draft/ }).click();
  await expect(rent).toHaveURL(/\/rent\/contracts\/[a-z0-9]+$/);
  await expect(rent.getByText("Draft").first()).toBeVisible();

  await rent.getByRole("button", { name: "Confirm & book machines" }).click();
  await expect(rent.getByText("Confirmed").first()).toBeVisible();

  // Dispatch needs the full pre-dispatch checklist
  await rent.getByRole("button", { name: /^Dispatch/ }).first().click();
  const dlg = rent.getByRole("dialog");
  await dlg.getByLabel("Vehicle no.").fill("GJ06ZZ0001");
  const submit = dlg.getByRole("button", { name: "Dispatch & create challan" });
  await expect(submit).toBeDisabled();
  const boxes = dlg.getByRole("checkbox");
  for (let i = 0; i < (await boxes.count()); i++) {
    const b = boxes.nth(i);
    if ((await b.getAttribute("aria-checked")) !== "true" && (await b.getAttribute("data-state")) !== "checked") await b.click();
  }
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(rent.getByText("On rent").first()).toBeVisible();
  await expect(rent.getByRole("tab", { name: "Challans 1" })).toBeVisible();
});

test("serve flow: log call → schedule → technician files report offline → manager verifies", async ({ browser }) => {
  test.setTimeout(180_000);
  const svc = await as(browser, "service@demo.sumesh.local");
  await expect(svc.getByTestId("desk-serve")).toBeVisible();

  // Log a call from the command-palette deep link
  await svc.goto("/serve/calls?new=1");
  const call = svc.getByRole("dialog");
  await expect(call.getByText("Log a service call")).toBeVisible();
  await pick(svc, "Customer", "Steel Works", /Demo Steel Works Ltd/);
  await call.getByPlaceholder(/BDV dropped/).fill("E2E: BDV low on furnace transformer, filtration needed");
  await call.getByRole("button", { name: "Log call" }).click();
  await expect(svc).toHaveURL(/\/serve\/calls\?id=/);
  await expect(svc.getByText("Open").first()).toBeVisible();

  // Schedule a visit; the best free technician is suggested
  await svc.getByRole("button", { name: "Schedule a visit" }).click();
  const sch = svc.getByRole("dialog");
  await sch.getByLabel("Visit date").fill(istDay(5));
  await expect(sch.getByRole("button", { name: "Schedule visit" })).toBeEnabled();
  await sch.getByRole("button", { name: "Schedule visit" }).click();
  await expect(svc.getByText("Scheduled").first()).toBeVisible();

  // Technician app on a phone: today's seeded job, done offline, synced when back online
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  const tech = await ctx.newPage();
  await login(tech, "technician@demo.sumesh.local", "/tech");
  if (!tech.url().includes("/tech")) await tech.goto("/tech");
  await expect(tech.getByText("My jobs")).toBeVisible();
  await tech.locator("main ul > li > button").first().click();
  await tech.getByRole("button", { name: /Start job|Continue/ }).click();

  await ctx.setOffline(true);
  await tech.getByRole("button", { name: "I have arrived on site" }).click();
  const before = tech.locator('input[aria-label*="before"]');
  if (await before.count()) { await before.nth(0).fill("41"); await before.nth(1).fill("26"); }
  await tech.getByRole("button", { name: "Next" }).click();
  await tech.getByLabel("Work done").fill("E2E: filtration 10 h at 60 °C, three passes.");
  await tech.getByRole("button", { name: "Next" }).click();
  const after = tech.locator('input[aria-label*="after"]');
  if (await after.count()) { await after.nth(0).fill("68"); await after.nth(1).fill("9"); }
  await tech.getByRole("button", { name: "Next" }).click();
  await tech.getByRole("button", { name: "Skip photos" }).click();
  const box = (await tech.locator("canvas").boundingBox())!;
  await tech.mouse.move(box.x + 20, box.y + 40);
  await tech.mouse.down();
  await tech.mouse.move(box.x + 120, box.y + 90, { steps: 8 });
  await tech.mouse.move(box.x + 220, box.y + 50, { steps: 8 });
  await tech.mouse.up();
  await tech.getByLabel("Signed by (name)").fill("Demo Site Engineer");
  await tech.getByRole("button", { name: "Next" }).click();
  await tech.getByRole("button", { name: "Submit report" }).click();
  await expect(tech.getByTestId("outbox-count")).toBeVisible(); // queued while offline

  await ctx.setOffline(false);
  await tech.evaluate(() => window.dispatchEvent(new Event("online")));
  const filed = tech.getByText(/Filed SR\//);
  await expect(filed).toBeVisible({ timeout: 30_000 });
  await expect(tech.getByTestId("outbox-count")).toHaveCount(0);
  const srNo = (await filed.textContent())!.match(/SR\/[\d-]+\/\d+/)![0];
  await ctx.close();

  // Service manager verifies the report
  await svc.goto("/serve/site-reports");
  await svc.getByText(srNo).first().click();
  await svc.getByRole("button", { name: "Verify report" }).click();
  await expect(svc.getByText(/Verified by/)).toBeVisible();
});
