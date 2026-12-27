import { expect } from "@playwright/test";

import { storyText, test, writeOpening } from "./writers.ts";
import { EARLY_PRESS_MS } from "../../src/client/hooks/useIgnoreEarlyPress.ts";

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

test("a new writer agrees to the terms of service on the way to their first story, and can turn back", async ({
  names,
  page,
}) => {
  const opening = "The lighthouse went dark at noon.";
  const ownName = page.waitForResponse((response) => response.url().endsWith("/api/users/me"));
  await page.goto("/new-story");
  await ownName;
  await page.getByRole("textbox", { name: "Opening" }).fill(opening);
  await page.getByRole("button", { name: "Add your name" }).click();
  await page.getByLabel("Your name").fill(names.ana);
  const start = page.getByRole("button", { name: "Agree and start" });
  const terms = page.getByRole("heading", { name: "Terms of service" });

  await start.click();
  await expect(terms).toBeFocused();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(terms).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Opening" })).toHaveValue(opening);
  await expect(page.getByLabel("Your name")).toHaveValue(names.ana);

  await start.click();
  // The terms page ignores a press in its first moment.
  await expect(terms).toBeVisible();
  await page.waitForTimeout(EARLY_PRESS_MS);
  await page.getByRole("button", { name: "Agree and continue" }).click();

  await expect(page).toHaveURL(/\/[a-z0-9]{5}$/);
  await expect(storyText(page)).toContainText(opening);
});
