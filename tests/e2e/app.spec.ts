import { expect, test, type Page } from "@playwright/test";
import { ADMIN } from "../../playwright.config";

// Set SCREENSHOTS=1 to refresh the README images from the running app.
async function screenshot(page: Page, name: string) {
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true });
}

async function logIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Provider dashboard" })).toBeVisible();
}

async function sendEnquiry(page: Page, name: string, mobile: string, service: string) {
  await page.goto("/request-service");
  await page.getByLabel("Customer name").fill(name);
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("Service type").selectOption(service);
  await page.getByLabel("Description").fill("Need a quote this week");
  await page.getByRole("button", { name: "Send enquiry" }).click();
}

test("form explains invalid input and moves focus to it", async ({ page }) => {
  await page.goto("/request-service");
  await page.getByRole("button", { name: "Send enquiry" }).click();
  await expect(page.getByText("Name must be at least 2 characters")).toBeVisible();
  await expect(page.getByText("Choose a service", { exact: true }).last()).toBeVisible();
  await expect(page.getByLabel("Customer name")).toBeFocused();
});

test("a new enquiry appears on an open dashboard without a refresh", async ({ page, context }) => {
  await logIn(page);
  await expect(page.getByRole("region", { name: /^Provider \d$/ })).toHaveCount(8);

  const visitor = await context.newPage();
  await sendEnquiry(visitor, "Asha Kulkarni", "98765 43210", "1");
  await expect(visitor.getByText("Enquiry sent to Provider 1, Provider 2, Provider 3.")).toBeVisible();
  await screenshot(visitor, "request-service");
  await sendEnquiry(visitor, "Asha Kulkarni", "+91 9876543210", "1");
  await expect(visitor.getByText("You have already requested this service")).toBeVisible();

  await page.bringToFront();
  for (const id of [1, 2, 3]) {
    await expect(page.getByRole("region", { name: `Provider ${id}` }).getByText("Asha Kulkarni")).toBeVisible();
  }
  await expect(page.getByText("Asha Kulkarni")).toHaveCount(3);

  await page.getByLabel("Search leads").fill("nobody");
  await expect(page.getByText("No leads match these filters.")).toHaveCount(8);
});

test("admin pages need a login, and logout ends it", async ({ page }) => {
  for (const path of ["/dashboard", "/test-tools"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/login$/);
  }
  await logIn(page);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("test tools show concurrency, pending, payment and notification recovery", async ({ page }) => {
  await logIn(page);
  await page.goto("/test-tools");
  const result = page.locator("section", { hasText: "Result:" });
  const provider1 = page.getByRole("heading", { name: "Provider 1", exact: true }).locator("..");

  await page.getByRole("button", { name: "20 at once" }).click();
  await expect(result.getByText("PASS", { exact: true })).toBeVisible();
  await expect(result.getByText("20 created, 0 rejected as duplicates.")).toBeVisible();
  await screenshot(page, "test-tools");

  await page.getByRole("button", { name: "Expire subscription" }).click();
  await expect(provider1.getByText("Subscription expired")).toBeVisible();
  await page.getByLabel("Service", { exact: true }).selectOption("1");
  await page.getByRole("button", { name: "1 lead" }).click();
  await expect(page.getByRole("cell", { name: "A required provider has no active subscription" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Invalid signature" }).click();
  await expect(result.getByText('"httpStatus": 401')).toBeVisible();
  await expect(provider1.getByText("Subscription expired")).toBeVisible();

  await page.getByRole("button", { name: "Duplicate webhook" }).click();
  await expect(result.getByText('"duplicate": true').first()).toBeVisible();
  await expect(provider1.getByText("Subscription active")).toBeVisible();
  await expect(provider1.getByText("0 of 10 leads used")).toBeVisible();

  await page.getByLabel("Make their notifications fail").check();
  await page.getByLabel("Service", { exact: true }).selectOption("2");
  await page.getByRole("button", { name: "1 lead" }).click();
  await expect(page.getByText("Simulated delivery failure")).toHaveCount(3);
  await page.getByRole("button", { name: "Retry all failed" }).click();
  await expect(page.getByText("Every notification has been sent.")).toBeVisible();
  await expect(page.getByText("FAIL", { exact: true })).toHaveCount(0);

  await page.goto("/dashboard");
  await expect(page.getByText(/Page 1 of/).first()).toBeVisible();
  await screenshot(page, "dashboard");
});

test("pages fit a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await logIn(page);
  for (const path of ["/", "/request-service", "/dashboard", "/test-tools"]) {
    await page.goto(path);
    await page.waitForLoadState("load");
    if (path === "/test-tools") await expect(page.getByText("Provider quotas")).toBeVisible();
    if (path === "/dashboard") await expect(page.getByRole("region", { name: "Provider 8" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
