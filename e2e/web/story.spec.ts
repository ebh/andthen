import { expect, type Locator, type Page } from "@playwright/test";

import {
  PHONE,
  addPassage,
  closeSheet,
  expectPageNotReloaded,
  joinStory,
  test,
  openSheet,
  newWriter,
  setShowAuthors,
  startStory,
  storyText,
  tagPage,
  turnBanner,
} from "./writers.ts";

test("two writers take turns and each sees the other's passage live", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  await expect(turnBanner(ana)).toContainText("Waiting for someone to join");
  await tagPage(ana);

  await joinStory(ben, inviteLink, names.ben);
  await tagPage(ben);

  // Ana's open page learns of the join over the live socket; she never reloads.
  await expect(turnBanner(ana)).toContainText(`It’s ${names.ben}’s turn`);
  await expect(turnBanner(ben)).toContainText("It’s your turn");

  await addPassage(ben, "A boat drifted in with no one aboard.");
  await expect(storyText(ana)).toContainText("A boat drifted in with no one aboard.");
  await expect(turnBanner(ana)).toContainText("It’s your turn");
  await expect(turnBanner(ben)).toContainText(`It’s ${names.ana}’s turn`);

  await addPassage(ana, "Its lantern was still warm.");
  await expect(storyText(ben)).toContainText("Its lantern was still warm.");
  await expect(turnBanner(ben)).toContainText("It’s your turn");

  await expectPageNotReloaded(ana);
  await expectPageNotReloaded(ben);
});

test("a reload keeps the story and the writer's place in it", async ({ names, browser }) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "Rain fell on the empty market.");
  await joinStory(ben, inviteLink, names.ben);
  await addPassage(ben, "A single stall was still lit.");
  await expect(turnBanner(ana)).toContainText("It’s your turn");

  await ana.reload();

  await expect(storyText(ana)).toContainText("Rain fell on the empty market.");
  await expect(storyText(ana)).toContainText("A single stall was still lit.");
  await expect(turnBanner(ana)).toContainText("It’s your turn");
});

test("with three writers, someone else can skip the writer whose turn it is", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);
  const cy = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The train stopped between stations.");
  await joinStory(ben, inviteLink, names.ben);
  await joinStory(cy, inviteLink, names.cy);
  await expect(turnBanner(cy)).toContainText(`It’s ${names.ben}’s turn`);

  // The writer holding the turn gets no skip button. Wait until Ben's page shows it is his turn,
  // so the button is absent because of the rule and not because the page hasn't loaded.
  await expect(turnBanner(ben)).toContainText("It’s your turn");
  await expect(ben.getByRole("button", { name: /^Skip/ })).toHaveCount(0);

  await openSheet(cy);
  await cy.getByRole("button", { name: `Skip ${names.ben}` }).click();
  await closeSheet(cy);

  await expect(turnBanner(cy)).toContainText("It’s your turn");
  await expect(turnBanner(ben)).toContainText(`It’s ${names.cy}’s turn`);
  await expect(turnBanner(ana)).toContainText(`It’s ${names.cy}’s turn`);
});

test("authors sit in a margin on wide screens and behind a toggle on phones", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser, PHONE);

  const inviteLink = await startStory(ana, names.ana, "The bridge hummed at dusk.");
  await joinStory(ben, inviteLink, names.ben);

  await expect(storyText(ana).getByText(names.ana, { exact: true })).toBeVisible();

  const authorOnPhone = storyText(ben).getByText(names.ana, { exact: true });
  await expect(storyText(ben)).toContainText("The bridge hummed at dusk.");
  await expect(authorOnPhone).toBeHidden();

  await setShowAuthors(ben, true);
  await expect(authorOnPhone).toBeVisible();

  await setShowAuthors(ben, false);
  await expect(authorOnPhone).toBeHidden();
});

test("turns share a paragraph until a writer starts a new one, and authors highlight their turns", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser, PHONE);
  const inviteLink = await startStory(ana, names.ana, "The bridge hummed at dusk.");
  await joinStory(ben, inviteLink, names.ben);

  await addPassage(ben, "The lamps came on.");
  await addPassage(ana, "Morning came at last.", { newParagraph: true });

  const paragraphs = storyText(ana).getByRole("paragraph");
  await expect(paragraphs).toHaveText([
    "The bridge hummed at dusk. The lamps came on.",
    "Morning came at last.",
  ]);

  await storyText(ana).getByRole("button", { name: names.ben }).hover();
  await expect(storyText(ana).locator("mark")).toHaveText("The lamps came on.");
  await ana.mouse.move(0, 0);
  await expect(storyText(ana).locator("mark")).toHaveCount(0);

  await expect(storyText(ben)).toContainText("Morning came at last.");
  await setShowAuthors(ben, true);
  await storyText(ben).getByRole("button", { name: names.ana }).first().click();
  await ben.getByRole("menuitemcheckbox", { name: "Highlight passages" }).click();
  await expect(storyText(ben).locator("mark")).toHaveText("The bridge hummed at dusk.");
});

test("a suggestion fills the composer but sends nothing", async ({ names, browser }) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The door had no handle.");
  await joinStory(ben, inviteLink, names.ben);
  await expect(turnBanner(ben)).toContainText("It’s your turn");

  await ben.getByRole("button", { name: "Suggest" }).click();
  const suggestion = ben.getByRole("list", { name: "Suggestions" }).getByRole("button").first();
  const suggestionText = (await suggestion.textContent()) ?? "";
  expect(suggestionText).not.toBe("");

  await suggestion.click();

  await expect(ben.getByLabel("Your passage")).toHaveValue(suggestionText);
  // Both pages have loaded the story, so a missing suggestion means it was not sent.
  await expect(storyText(ben)).toContainText("The door had no handle.");
  await expect(storyText(ana)).toContainText("The door had no handle.");
  await expect(storyText(ben)).not.toContainText(suggestionText);
  await expect(storyText(ana)).not.toContainText(suggestionText);
  await expect(turnBanner(ben)).toContainText("It’s your turn");
});

test("a second writer opens the invite link, joins by name and sees the story page", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  expect(inviteLink).toBe(ana.url());

  await ben.goto(inviteLink);
  await expect(ben.getByRole("heading", { name: "Join this story" })).toBeVisible();
  await expect(ben.getByLabel("Invite link")).toHaveCount(0);

  await joinStory(ben, inviteLink, names.ben);

  await openSheet(ben);
  await expect(ben.getByLabel("Invite link")).toHaveValue(inviteLink);
  await closeSheet(ben);
  await expect(ben.getByRole("heading", { name: "Join this story" })).toHaveCount(0);
});

test("a page taller than a short screen scrolls to its last control", async ({
  names,
  browser,
}) => {
  // Short enough that the invite link falls below the fold before anyone has joined.
  const screenHeight = 400;
  const ana = await newWriter(browser, { width: 375, height: screenHeight });
  await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  const copyLink = ana.getByRole("button", { name: "Copy link" });
  const bottomOfCopyLink = async (): Promise<number> => {
    const box = await copyLink.boundingBox();
    return box === null ? Number.NaN : box.y + box.height;
  };

  // The phone layout puts a compact header, then the story, then the invite link: the story starts within the first screen and the button starts below the fold.
  const storyTop = (await storyText(ana).boundingBox())?.y ?? Number.NaN;
  expect(storyTop).toBeLessThan(screenHeight);
  expect(await bottomOfCopyLink()).toBeGreaterThan(screenHeight);

  // A real wheel scroll, not scrollIntoView: scrollIntoView also works on a page clipped by overflow: hidden.
  await ana.mouse.move(100, 300);
  await ana.mouse.wheel(0, 1000);

  await expect.poll(bottomOfCopyLink).toBeLessThanOrEqual(screenHeight);
  await copyLink.click();
});

test("on a short phone screen the write button takes the writer to the composer and steps aside", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser, { width: 375, height: 300 });
  const inviteLink = await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  await joinStory(ben, inviteLink, names.ben);

  // Real layout decides whether the composer is below the fold, which jsdom cannot.
  const write = ben.getByRole("button", { name: "Write your passage" });
  await expect(write).toBeVisible();
  await write.click();

  await expect(ben.getByLabel("Your passage")).toBeFocused();
  await expect(write).toBeHidden();

  // The field grows with the draft and never scrolls inside itself, which would hide its first lines.
  const field = ben.getByLabel("Your passage");
  await field.fill("By morning the boats sat in the road and the road was nowhere. ".repeat(4));
  await expect
    .poll(async () => field.evaluate((box) => box.scrollHeight - box.clientHeight))
    .toBeLessThanOrEqual(0);

  // Pins that the button leaves the page in place once the turn passes: the reader can scroll all
  // the way back up.
  await ben.getByLabel("Your passage").fill("The keeper struck a match.");
  await ben.getByRole("button", { name: "Add to the story" }).click();
  await expect(turnBanner(ben)).toContainText(`It’s ${names.ana}’s turn`);
  await ben.mouse.move(100, 100);
  await ben.mouse.wheel(0, -2000);
  await expect(turnBanner(ben)).toBeInViewport({ ratio: 1 });

  // The button is for the writer whose turn it is, however much of the page is below the screen.
  await ben.reload();
  await expect(turnBanner(ben)).toBeInViewport({ ratio: 1 });
  await expect(write).toBeHidden();
});

// Playwright has no on-screen keyboard, so the test shrinks what `visualViewport` reports, which is
// all a phone's browser does when its keyboard opens.
test("the keyboard in a phone's browser covers neither the bar nor the line being typed", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, PHONE);
  const ben = await newWriter(browser, PHONE);
  const inviteLink = await startStory(
    ana,
    names.ana,
    "The tide came in twice that night. ".repeat(7),
  );
  await joinStory(ben, inviteLink, names.ben);
  const field = ben.getByRole("textbox", { name: "Your passage" });
  const bar = ben.getByRole("button", { name: "Add to the story" });
  const keyboardTop = 400;

  await field.focus();
  await openKeyboard(ben, keyboardTop);
  await field.pressSequentially(
    "By morning the boats sat in the road and the road was nowhere. ".repeat(3),
  );

  await expect.poll(async () => bottomOf(bar)).toBeLessThanOrEqual(keyboardTop);
  const barTop = (await bar.boundingBox())?.y ?? 0;
  await expect.poll(async () => bottomOf(field)).toBeLessThanOrEqual(barTop);

  // Rereading with the field still focused: the page stays where the writer scrolled it.
  await field.hover();
  await ben.mouse.wheel(0, -5000);
  const opening = ben.getByText("The tide came in twice that night.").first();
  await expect(opening).toBeInViewport();
  await ben.waitForTimeout(500);
  await expect(opening).toBeInViewport();
  // A taller keyboard makes the page shorter, and still leaves the writer where they are.
  await openKeyboard(ben, keyboardTop - 40);
  await expect.poll(async () => bottomOf(bar)).toBeLessThanOrEqual(keyboardTop - 40);
  await ben.waitForTimeout(500);
  await expect(opening).toBeInViewport();
  await openKeyboard(ben, keyboardTop);
  await expect(field).toBeFocused();
  await ben.keyboard.type("x");
  await expect.poll(async () => bottomOf(field)).toBeLessThanOrEqual(barTop);
});

test("the keyboard in a phone's browser does not cover the name field on the start and join pages", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, PHONE);
  const inviteLink = await startStory(ana, names.ana, "The tide came in twice that night.");
  const ben = await newWriter(browser, PHONE);
  const keyboardTop = 300;

  await ben.goto("/");
  await expectNameAboveKeyboard(ben, keyboardTop);
  await ben.goto(inviteLink);
  await expectNameAboveKeyboard(ben, keyboardTop);
});

test("on the start page, going from the name to the opening with the keyboard open shows the button", async ({
  browser,
}) => {
  const ana = await newWriter(browser, PHONE);
  const keyboardTop = 340;
  const start = ana.getByRole("button", { name: "Start the story" });

  await ana.goto("/");
  await expectNameAboveKeyboard(ana, keyboardTop);
  expect(await bottomOf(start)).toBeGreaterThan(keyboardTop);
  await ana.getByRole("textbox", { name: "Opening passage" }).focus();

  await expect.poll(async () => bottomOf(start)).toBeLessThanOrEqual(keyboardTop);
});

test("a writer whose turn is skipped while they type keeps their text and cannot add it", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);
  const cy = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The train stopped between stations.");
  await joinStory(ben, inviteLink, names.ben);
  await joinStory(cy, inviteLink, names.cy);
  await expect(turnBanner(ben)).toContainText("It’s your turn");
  await ben.getByLabel("Your passage").fill("A porter walked the length");

  await openSheet(cy);
  await cy.getByRole("button", { name: `Skip ${names.ben}` }).click();
  await closeSheet(cy);

  await expect(turnBanner(ben)).toContainText(`It’s ${names.cy}’s turn`);
  await expect(ben.getByLabel("Your passage")).toHaveValue("A porter walked the length");
  await expect(ben.getByRole("status").filter({ hasText: "Your turn passed" })).toHaveText(
    `Your turn passed. It’s ${names.cy}’s turn.`,
  );
  await expect(ben.getByRole("button", { name: "Add to the story" })).toBeDisabled();
  await expect(ben.getByRole("button", { name: "Suggest" })).toHaveCount(0);
});

async function expectNameAboveKeyboard(page: Page, keyboardTop: number): Promise<void> {
  const name = page.getByRole("textbox", { name: "Your name" });
  await name.focus();
  await openKeyboard(page, keyboardTop);

  await expect.poll(async () => bottomOf(name)).toBeLessThanOrEqual(keyboardTop);
  await expect(name).toBeInViewport({ ratio: 1 });
}

async function openKeyboard(page: Page, keyboardTop: number): Promise<void> {
  await page.evaluate((height) => {
    Object.defineProperty(VisualViewport.prototype, "height", { get: () => height });
    window.visualViewport?.dispatchEvent(new Event("resize"));
  }, keyboardTop);
}

async function bottomOf(element: Locator): Promise<number> {
  const box = await element.boundingBox();

  return box === null ? Number.POSITIVE_INFINITY : box.y + box.height;
}
