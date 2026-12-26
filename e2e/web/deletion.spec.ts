import { expect } from "@playwright/test";

import {
  MY_TURN,
  PHONE,
  expectPageNotReloaded,
  expectTurn,
  joinStory,
  newWriter,
  startStory,
  storyText,
  tagPage,
  test,
} from "./writers.ts";

const DESKTOP = { width: 1280, height: 800 };
const SMALL_PHONE = { width: 320, height: 568 };
const REMOVED = "This passage was removed.";

test("a writer with no account deletes their data, and it goes from the other writer’s open page", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, PHONE);
  const ben = await newWriter(browser, DESKTOP);
  const opening = "The last bus left without its driver.";
  const link = await startStory(ana, names.ana, opening);
  await joinStory(ben, link, names.ben);
  await tagPage(ben);

  await ana.goto("/");
  await ana.getByRole("button", { name: "Delete my data" }).click();
  await ana
    .getByRole("alertdialog", { name: "Delete your data?" })
    .getByRole("button", { name: "Delete my data" })
    .click();
  await expect(ana.getByRole("heading", { name: "Your data is deleted" })).toBeVisible();

  await expect(storyText(ben).getByRole("img", { name: REMOVED })).toBeVisible();
  await expect(storyText(ben)).not.toContainText(opening);
  await expect(ben.getByRole("button", { name: "Deleted user, passage 1" })).toBeVisible();
  await expect(ben.getByText(names.ana)).toHaveCount(0);
  await expectTurn(ben, MY_TURN);
  await expectPageNotReloaded(ben);

  await ana.getByRole("button", { name: "Go to the home page" }).click();
  await expect(ana.getByRole("link", { name: "Start a story" })).toBeVisible();
  await expect(ana.getByRole("button", { name: /^Delete my/ })).toHaveCount(0);
});

test("on a small phone, a failed deletion leaves its retry in view", async ({ names, browser }) => {
  const ana = await newWriter(browser, SMALL_PHONE);
  await startStory(ana, names.ana, "The ferry sounded its horn at an empty pier.");
  await ana.route("**/api/users/me", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 500, json: { error: "internal_error" } })
      : route.continue(),
  );

  await ana.goto("/");
  await ana.getByRole("button", { name: "Delete my data" }).click();
  const dialog = ana.getByRole("alertdialog");
  const agree = dialog.getByRole("button", { name: "Delete my data" });
  // Too long to share this width with Cancel, so it takes a row of its own, under it.
  await expect(async () => {
    const cancel = await dialog.getByRole("button", { name: "Cancel" }).boundingBox();
    const under = await agree.boundingBox();
    expect(under?.y).toBeGreaterThan((cancel?.y ?? 0) + (cancel?.height ?? 0));
  }).toPass();
  await agree.click();

  await expect(ana.getByRole("button", { name: "Try again" })).toBeInViewport({ ratio: 1 });
  await expect(ana.getByText("Couldn’t finish deleting.")).toBeInViewport({ ratio: 1 });
});

test("on a desk, a failed deletion with no stories left stands apart from the contact line", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, DESKTOP);
  await startStory(ana, names.ana, "The kettle boiled in an empty house.");
  await ana.route("**/api/users/me", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 500, json: { error: "internal_error" } })
      : route.continue(),
  );
  // Someone who left their only story: nothing to list, and still data to delete.
  await ana.route("**/api/stories", (route) =>
    route.fulfill({ json: { stories: [], nextCursor: null } }),
  );

  await ana.goto("/");
  await ana.getByRole("button", { name: "Delete my data" }).click();
  await ana.getByRole("alertdialog").getByRole("button", { name: "Delete my data" }).click();

  const message = ana.getByText("Couldn’t finish deleting.");
  await expect(message).toBeVisible();
  const above = await ana.getByRole("link", { name: "support@andthen.page" }).boundingBox();
  const below = await message.boundingBox();
  expect((below?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0))).toBeGreaterThanOrEqual(8);
});
