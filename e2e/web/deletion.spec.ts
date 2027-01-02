import { expect, type Page, type Response, type Route } from "@playwright/test";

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
  pressOnceReady,
} from "./writers.ts";

const DESKTOP = { width: 1280, height: 800 };
const SHORT_PHONE = { width: 320, height: 480 };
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

  await ana.goto("/settings");
  await ana.getByRole("button", { name: "Delete my data" }).click();
  await pressOnceReady(
    ana
      .getByRole("alertdialog", { name: "Delete your data?" })
      .getByRole("button", { name: "Delete my data" }),
  );
  await expect(ana.getByRole("heading", { name: "Your data is deleted" })).toBeVisible();

  await expect(storyText(ben).getByRole("img", { name: REMOVED })).toBeVisible();
  await expect(storyText(ben)).not.toContainText(opening);
  await expect(ben.getByRole("button", { name: "Deleted user, passage 1" })).toBeVisible();
  await expect(ben.getByText(names.ana)).toHaveCount(0);
  await expectTurn(ben, MY_TURN);
  await expectPageNotReloaded(ben);

  const homeAsked = ana.waitForResponse(isAboutMe);
  // The way home ignores a press in its first moments.
  await expect(async () => {
    await ana.getByRole("button", { name: "Go to the home page" }).click({ timeout: 1000 });
    await expect(ana.getByRole("heading", { name: /^Write it together/ })).toBeVisible();
  }).toPass();
  await homeAsked;
  // Three groups ask: the name, whether suggestions may be used, and whether anything is held to delete.
  let answers = 0;
  ana.on("response", (response) => {
    answers += isAboutMe(response) ? 1 : 0;
  });
  await ana.getByRole("link", { name: "Settings" }).click();
  await expect.poll(() => answers).toBe(3);
  await expect(ana.getByRole("group", { name: "Help" })).toBeVisible();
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

  await ana.goto("/settings");
  await ana.getByRole("button", { name: "Delete my data" }).click();
  const dialog = ana.getByRole("alertdialog");
  const agree = dialog.getByRole("button", { name: "Delete my data" });
  // Too long to share this width with Cancel, so it takes a row of its own, under it.
  await expect(async () => {
    const cancel = await dialog.getByRole("button", { name: "Cancel" }).boundingBox();
    const under = await agree.boundingBox();
    expect(under?.y).toBeGreaterThan((cancel?.y ?? 0) + (cancel?.height ?? 0));
  }).toPass();
  await pressOnceReady(agree);

  await expect(ana.getByRole("button", { name: "Try again" })).toBeInViewport({ ratio: 1 });
  await expect(ana.getByText("Couldn’t finish deleting.")).toBeInViewport({ ratio: 1 });
});

test("news of a deletion can be scrolled clear of, and is in the middle of a page with no stories", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, SHORT_PHONE);
  const opening = "Every clock in the museum had stopped.";
  await startStory(ana, names.ana, opening);
  const story = ana.getByText(opening);

  const fail = await leaveWhileDeleting(ana);
  await expect(story).toBeVisible();
  const before = await story.boundingBox();
  await fail((route) => route.fulfill({ status: 500, json: { error: "internal_error" } }));
  const failed = ana.getByText("Couldn’t finish deleting.");
  await expect(failed).toBeVisible();
  expect(await story.boundingBox()).toEqual(before);
  await ana.mouse.move(100, 150);
  await expect(async () => {
    await ana.mouse.wheel(0, 3000);
    const storyBox = await story.boundingBox();
    const newsBox = await failed.boundingBox();
    expect((storyBox?.y ?? Infinity) + (storyBox?.height ?? 0)).toBeLessThan(newsBox?.y ?? 0);
  }).toPass();
  await ana.getByRole("button", { name: "Close message" }).click();

  await ana.setViewportSize(DESKTOP);
  const work = await leaveWhileDeleting(ana);
  await work((route) => route.continue());
  await expect(ana.getByRole("heading", { name: /^Write it together/ })).toBeVisible();
  const words = await ana.getByText("Your data is deleted.").boundingBox();
  const close = await ana.getByRole("button", { name: "Close message" }).boundingBox();
  const middle = ((words?.x ?? 0) + (close?.x ?? 0) + (close?.width ?? 0)) / 2;
  // The message has a little more room before its words than after its button.
  expect(Math.abs(middle - DESKTOP.width / 2)).toBeLessThan(16);
});

/** Goes home while a deletion waits for its answer, and returns what lets the answer come. */
async function leaveWhileDeleting(
  page: Page,
): Promise<(answer: (route: Route) => Promise<void>) => Promise<void>> {
  const answered = Promise.withResolvers<(route: Route) => Promise<void>>();
  await page.route("**/api/users/me", async (route) => {
    await (route.request().method() === "DELETE"
      ? (await answered.promise)(route)
      : route.continue());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Delete my data" }).click();
  await pressOnceReady(
    page
      .getByRole("alertdialog", { name: "Delete your data?" })
      .getByRole("button", { name: "Delete my data" }),
  );
  await expect(page.getByRole("button", { name: "Deleting…" })).toBeVisible();
  await page.goBack();

  return async (answer) => {
    answered.resolve(answer);
    await expect(page.getByRole("button", { name: "Close message" })).toBeVisible();
    await page.unroute("**/api/users/me");
  };
}

function isAboutMe(response: Response): boolean {
  return new URL(response.url()).pathname === "/api/users/me";
}
