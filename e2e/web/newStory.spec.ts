import { expect } from "@playwright/test";

import { test } from "./writers.ts";

test("a writer starts a story, the Worker creates it, and the browser's back button returns to the start page", async ({
  names,
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Your name").fill(names.ana);
  await page
    .getByLabel("Opening passage", { exact: true })
    .fill("The lighthouse went dark at noon.");

  const created = page.waitForResponse(
    (response) => response.url().endsWith("/api/stories") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Start the story" }).click();

  expect((await created).status()).toBe(201);
  await expect(page).toHaveURL(/\/[a-z0-9]{5}$/);
  await expect(page.getByRole("button", { name: "Copy invite link" }).first()).toBeVisible();

  await page.goBack();

  await expect(page).toHaveURL("/");
  await expect(page.getByLabel("Opening passage", { exact: true })).toBeVisible();
});
