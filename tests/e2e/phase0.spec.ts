import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "Demo@1234";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today/);
}

test("unauthenticated users are sent to login", async ({ page }) => {
  await page.goto("/settings/users");
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings%2Fusers/);
});

test("wrong password shows a plain-language error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@demo.sumesh.local");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/Email or password is incorrect/)).toBeVisible();
});

test("owner: today → command palette → users split view → create user", async ({ page }) => {
  await login(page, "owner@demo.sumesh.local");
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Demo/ })).toBeVisible();
  await expect(page.getByText("My day")).toBeVisible();

  // Command palette
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByRole("combobox").fill("users");
  await palette.getByRole("option", { name: /Settings.*Users/ }).first().click();
  await expect(page).toHaveURL(/\/settings\/users/);

  // Split view: select a row, detail opens, ↓ moves selection
  await page.getByRole("row", { name: /Demo Accounts/ }).click();
  const detail = page.getByRole("region", { name: "Record detail" });
  await expect(detail).toContainText("accounts@demo.sumesh.local");
  await page.getByRole("grid").press("ArrowDown");
  await expect(page).toHaveURL(/id=/);

  // Create a user
  const email = `e2e.${Date.now()}@demo.sumesh.local`;
  await page.getByRole("button", { name: "New user" }).click();
  const dialog = page.getByRole("dialog", { name: "New user" });
  await dialog.getByLabel("Full name").fill("E2E Test Person");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Role").selectOption({ label: "Viewer" });
  await dialog.getByLabel("Temporary password").fill("Passw0rd!x");
  await dialog.getByRole("button", { name: "Create user" }).click();
  await expect(detail).toContainText(email);

  // The audit log recorded it
  await page.goto("/settings/audit");
  await expect(page.getByRole("row", { name: /E2E Test Person/ }).first()).toBeVisible();
});

test("design system page renders signature components", async ({ page }) => {
  await login(page, "owner@demo.sumesh.local");
  await page.goto("/design");
  await expect(page.getByRole("navigation", { name: "Document chain" }).first()).toContainText("SO/26-27/0028");
  // line grid: Alt+N adds a line and totals stay live
  const firstCell = page.getByLabel("Line 1 item");
  await firstCell.click();
  await page.keyboard.press("Alt+n");
  await expect(page.getByLabel("Line 4 item")).toBeVisible();
  await expect(page.getByText("Grand total")).toBeVisible();
});

test("sales role cannot open settings and sees no settings in the rail", async ({ page }) => {
  await login(page, "sales@demo.sumesh.local");
  await expect(page.getByRole("navigation", { name: "Main navigation" })).not.toContainText("Roles & permissions");
  await page.goto("/settings/roles");
  await expect(page).toHaveURL(/\/no-access/);
  await expect(page.getByText(/Your role cannot open Roles & permissions/)).toBeVisible();
});

test("dark mode and compact density toggle", async ({ page }) => {
  await login(page, "owner@demo.sumesh.local");
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitem", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitem", { name: "Compact" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  // visible top-bar switch
  await page.getByRole("radio", { name: "Light mode" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);
  await page.getByRole("radio", { name: "Dark mode" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("login page offers a light/dark switch", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("radio", { name: "Dark mode" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("radio", { name: "Light mode" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);
});
