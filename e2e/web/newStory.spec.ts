import { expect } from "@playwright/test";

import { test, writeOpening } from "./writers.ts";

test("a writer starts a story, the Worker creates it, and the browser's back button returns to their stories", async ({
  names,
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start a story" }).click();
  await expect(page).toHaveURL("/new-story");

  const created = page.waitForResponse(
    (response) => response.url().endsWith("/api/stories") && response.request().method() === "POST",
  );
  await writeOpening(page, names.ana, "The lighthouse went dark at noon.");

  expect((await created).status()).toBe(201);
  await expect(page).toHaveURL(/\/[a-z0-9]{5}$/);
  await expect(page.getByRole("button", { name: "Copy invite link" }).first()).toBeVisible();

  await page.goBack();

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("region", { name: "Your stories" })).toContainText(
    "The lighthouse went dark at noon.",
  );
});
