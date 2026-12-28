import { expect, type Locator, type Page } from "@playwright/test";

import {
  MY_TURN,
  PHONE,
  addPassage,
  apiWriter,
  expectPageNotReloaded,
  expectTurn,
  joinStory,
  newWriter,
  openDetails,
  startStory,
  storyText,
  tagPage,
  test,
  turnLine,
  turnOf,
  pressOnceReady,
} from "./writers.ts";

const LINE_HEIGHT = 32;
const SIDEWAYS_PHONE = { width: 844, height: 390 };
const SHORT_PHONE = { width: 375, height: 407 };

test("two writers take turns and each sees the other's passage live", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  await expectTurn(ana, /^Waiting for someone to join/);
  await tagPage(ana);

  await joinStory(ben, inviteLink, names.ben);
  await tagPage(ben);

  // Ana's open page learns of the join over the live socket; she never reloads.
  await expectTurn(ana, turnOf(names.ben));
  await expectTurn(ben, MY_TURN);

  await addPassage(ben, "A boat drifted in with no one aboard.");
  await expect(storyText(ana)).toContainText("A boat drifted in with no one aboard.");
  await expectTurn(ana, MY_TURN);
  await expectTurn(ben, turnOf(names.ana));

  await addPassage(ana, "Its lantern was still warm.");
  await expect(storyText(ben)).toContainText("Its lantern was still warm.");
  await expectTurn(ben, MY_TURN);

  await expectPageNotReloaded(ana);
  await expectPageNotReloaded(ben);
});

test("a reload keeps the story and the writer's place in it", async ({ names, browser }) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "Rain fell on the empty market.");
  await joinStory(ben, inviteLink, names.ben);
  await addPassage(ben, "A single stall was still lit.");
  await expectTurn(ana, MY_TURN);

  await ana.reload();

  await expect(storyText(ana)).toContainText("Rain fell on the empty market.");
  await expect(storyText(ana)).toContainText("A single stall was still lit.");
  await expectTurn(ana, MY_TURN);
});

// Pins that a paragraph takes its direction from its passages, which only a browser works out. With a
// direction set on each passage, the paragraph ran left to right and put them in the wrong order.
test("a paragraph written in Hebrew runs from the right", async ({ names, browser }) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);
  const first = "הדלת נפתחה!";
  const second = "מישהו נכנס.";

  const inviteLink = await startStory(ana, names.ana, first);
  await joinStory(ben, inviteLink, names.ben);
  await addPassage(ben, second);

  const paragraph = storyText(ben).getByRole("paragraph").filter({ hasText: second });
  await expect(paragraph).toHaveCSS("direction", "rtl");
  const [firstBox, secondBox] = await Promise.all([
    paragraph.getByText(first).boundingBox(),
    paragraph.getByText(second).boundingBox(),
  ]);
  expect(firstBox?.x).toBeGreaterThan(secondBox?.x ?? Infinity);
});

test("with three writers, someone else can skip the writer whose turn it is", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser, PHONE);
  const cy = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The train stopped between stations.");
  await joinStory(ben, inviteLink, names.ben);
  await joinStory(cy, inviteLink, names.cy);
  await expectTurn(cy, turnOf(names.ben));

  // The writer holding the turn gets no skip button. Wait until Ben's page shows it is his turn,
  // so the button is absent because of the rule and not because the page hasn't loaded.
  await expectTurn(ben, MY_TURN);
  await openDetails(ben);
  await expect(ben.getByRole("button", { name: /^Skip/ })).toHaveCount(0);

  await skipTurn(cy);

  await expectTurn(cy, MY_TURN);
  await expectTurn(ben, turnOf(names.cy));
  await expectTurn(ana, turnOf(names.cy));
});

test("turns share a paragraph until a writer starts a new one, and each names its author", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser, PHONE);
  const inviteLink = await startStory(ana, names.ana, "The bridge hummed at dusk.");
  await joinStory(ben, inviteLink, names.ben);

  await addPassage(ben, "The lamps came on.");
  await expectTurn(ana, MY_TURN);
  await addPassage(ana, "Morning came at last.", { newParagraph: true });

  await expect(storyText(ana).getByRole("paragraph")).toHaveText([
    "The bridge hummed at dusk. The lamps came on.",
    "Morning came at last.",
  ]);

  // A wide screen names every author level with the first line of the passage, which only real
  // layout can place.
  const passage = storyText(ana).getByText("Morning came at last.");
  const author = storyText(ana).getByRole("button", { name: `${names.ana}, passage 3` });
  await expect(author).toBeVisible();
  await expect
    .poll(async () => Math.abs((await middleOf(author)) - (await middleOf(passage))))
    .toBeLessThan(6);

  // A phone names an author on a tap.
  const whoWroteThis = ben.getByRole("group", { name: "Who wrote this" });
  await storyText(ben).getByText("The bridge hummed at dusk.").click();
  await expect(whoWroteThis).toContainText(names.ana);
  await whoWroteThis.getByRole("button", { name: "Close" }).click();
  await expect(whoWroteThis).toHaveCount(0);
});

// A question has to show both answers, which only a real layout can tell.
test("a short phone shows both answers to the consent question without scrolling", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);
  const inviteLink = await startStory(ana, names.ana, "The door had no handle.");
  await joinStory(ben, inviteLink, names.ben);
  await expectTurn(ben, MY_TURN);
  await ben.setViewportSize({ width: 375, height: 667 });

  await ben.getByLabel("Your passage").focus();
  await ben.getByRole("button", { name: "Suggest" }).click();

  const answers = [
    ben.getByRole("button", { name: "Continue" }),
    ben.getByRole("button", { name: "Not now" }),
  ];
  await Promise.all(answers.map((answer) => expect(answer).toBeInViewport({ ratio: 1 })));
  await ben.setViewportSize({ width: 320, height: 568 });
  await Promise.all(answers.map((answer) => expect(answer).toBeInViewport({ ratio: 1 })));
});

// The one journey through consent: putting it off, then agreeing, against the real Worker.
test("a suggestion, once agreed to, can be reported, and one picked is not sent", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser);

  const inviteLink = await startStory(ana, names.ana, "The door had no handle.");
  await joinStory(ben, inviteLink, names.ben);
  await expectTurn(ben, MY_TURN);

  await ben.getByLabel("Your passage").focus();
  const suggest = ben.getByRole("button", { name: "Suggest" });
  const consent = ben.getByRole("heading", { name: "Send story text to AI?" });
  await suggest.click();
  await ben.getByRole("button", { name: "Not now" }).click();
  await expect(consent).toHaveCount(0);
  await suggest.click();
  await pressOnceReady(ben.getByRole("button", { name: "Continue" }));
  const list = ben.getByRole("list", { name: "Suggestions" });

  await ben.getByRole("button", { name: "Report suggestion 2" }).click();
  await ben.getByRole("button", { name: "Something else that breaks the rules" }).click();
  await expect(ben.getByText("Report sent.").first()).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(2);

  const suggestion = list.getByRole("button").first();
  const suggestionText = (await suggestion.textContent()) ?? "";
  expect(suggestionText).not.toBe("");

  await suggestion.click();

  await expect(ben.getByLabel("Your passage")).toHaveValue(suggestionText);
  // Both pages have loaded the story, so a missing suggestion means it was not sent.
  await expect(storyText(ben)).toContainText("The door had no handle.");
  await expect(storyText(ana)).toContainText("The door had no handle.");
  await expect(storyText(ben)).not.toContainText(suggestionText);
  await expect(storyText(ana)).not.toContainText(suggestionText);
  await expectTurn(ben, MY_TURN);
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
  await expect(storyText(ben)).toHaveCount(0);

  await joinStory(ben, inviteLink, names.ben);

  await expect(ben.getByRole("heading", { name: "Join this story" })).toHaveCount(0);
});

test("a page taller than a short screen scrolls to its last control", async ({
  names,
  browser,
}) => {
  // Short enough that the invite link falls below the fold before anyone has joined.
  const screenHeight = 300;
  const ana = await newWriter(browser, { width: 375, height: screenHeight });
  await startStory(ana, names.ana, "The lighthouse went dark at noon. ".repeat(8));
  const copyLink = ana.getByRole("button", { name: "Copy invite link" });
  const bottomOfCopyLink = async (): Promise<number> => {
    const box = await copyLink.boundingBox();
    return box === null ? Number.NaN : box.y + box.height;
  };

  // The story starts within the first screen, and the invite button after it below the fold.
  const storyTop = (await storyText(ana).boundingBox())?.y ?? Number.NaN;
  expect(storyTop).toBeLessThan(screenHeight);
  expect(await bottomOfCopyLink()).toBeGreaterThan(screenHeight);

  // A real wheel scroll, not scrollIntoView: scrollIntoView also works on a page clipped by overflow: hidden.
  await ana.mouse.move(100, 150);
  await ana.mouse.wheel(0, 1000);

  await expect.poll(bottomOfCopyLink).toBeLessThanOrEqual(screenHeight);
  await copyLink.click();
});

test("on a phone the write button takes the writer to the field and steps aside", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const ben = await newWriter(browser, { width: 375, height: 300 });
  const inviteLink = await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  await joinStory(ben, inviteLink, names.ben);

  const write = ben.getByRole("button", { name: "Write your passage" });
  await expect(write).toBeInViewport({ ratio: 1 });
  await write.click();

  await expect(ben.getByLabel("Your passage")).toBeFocused();
  await expect(ben.getByLabel("Your passage")).toBeInViewport();
  await expect(write).toHaveCount(0);

  // The field grows with the draft and never scrolls inside itself, which would hide its first lines.
  const field = ben.getByLabel("Your passage");
  await field.fill("By morning the boats sat in the road and the road was nowhere. ".repeat(4));
  await expect
    .poll(async () => field.evaluate((box) => box.scrollHeight - box.clientHeight))
    .toBeLessThanOrEqual(0);

  await ben.getByLabel("Your passage").fill("The keeper struck a match.");
  await ben.getByRole("button", { name: "Add to the story" }).click();
  await expectTurn(ben, turnOf(names.ana));
  await expect(write).toHaveCount(0);

  await ben.mouse.move(100, 100);
  await ben.mouse.wheel(0, -2000);
  await expect(turnLine(ben)).toBeInViewport({ ratio: 1 });
});

test("a reader finds where they stopped when they open the story on another device", async ({
  names,
  browser,
}) => {
  const ben = apiWriter();
  const cy = apiWriter();
  const storyId = await ben.start(passageOf(1), names.ben);
  await cy.join(storyId, names.cy);
  await cy.write(storyId, passageOf(2), true);
  await ben.write(storyId, passageOf(3), true);
  await cy.write(storyId, passageOf(4), true);
  await ben.write(storyId, passageOf(5), true);
  await cy.write(storyId, passageOf(6), true);

  const phone = await newWriter(browser, PHONE);
  await joinStory(phone, `/${storyId}`, names.ana);
  await expect(phone.getByRole("heading", { name: NEW })).toHaveCount(0);
  await phone.getByText(passageOf(4)).scrollIntoViewIfNeeded();
  const saved = await phone.waitForResponse((response) =>
    response.url().endsWith("/last-read-passage"),
  );
  expect(saved.status()).toBe(204);

  const laptop = await newWriter(browser, { width: 1280, height: 500 });
  await laptop.context().addCookies(await phone.context().cookies());
  await laptop.goto(`/${storyId}`);

  const mark = laptop.getByRole("heading", { name: NEW });
  await expect(mark).toBeInViewport();
  const markTop = await topOf(mark);
  expect(await topOf(laptop.getByText(passageOf(4)))).toBeLessThan(markTop);
  expect(await topOf(laptop.getByText(passageOf(5)))).toBeGreaterThan(markTop);
});

// A page that fits on the screen never scrolls or changes size, so nothing but the passage itself
// says that the reader has it in front of them.
test("a story that fits on one screen saves what was read as it arrives", async ({
  names,
  browser,
}) => {
  const ben = apiWriter();
  const storyId = await ben.start("The lighthouse went dark at noon.", names.ben);
  const ana = await newWriter(browser, { width: 1280, height: 900 });
  await joinStory(ana, `/${storyId}`, names.ana);

  await addPassage(ana, "A boat drifted in.");
  await expect(ana.getByRole("status").filter({ hasText: /^Added\./ })).toBeAttached();
  await expect(ana.getByLabel("Your passage")).toHaveCount(0);
  expect(await ana.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");

  const saved = ana.waitForResponse((response) => response.url().endsWith("/last-read-passage"));
  await ben.write(storyId, "Its lantern was still warm.", true);
  await expect(storyText(ana)).toContainText("Its lantern was still warm.");
  expect((await saved).status()).toBe(204);

  await ana.reload();
  await expect(storyText(ana)).toContainText("Its lantern was still warm.");
  await expect(ana.getByRole("heading", { name: NEW })).toHaveCount(0);
});

test("a desk window too short for the rail scrolls it to its last action", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, { width: 1280, height: 380 });
  await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  const rail = ana.getByRole("complementary", { name: "About this story" });
  const leave = rail.getByRole("button", { name: "Leave story" });
  await expect(leave).not.toBeInViewport();

  await rail.hover({ position: { x: 100, y: 200 } });
  await ana.mouse.wheel(0, 1000);

  await expect(leave).toBeInViewport({ ratio: 1 });
});

// Only a browser scrolls for a key or a wheel. A page that has just opened gives focus to nothing,
// and the rail lies beside what scrolls, so both did nothing until the reader clicked the story.
test("a desk reader scrolls the story by key before any click, and by wheel over the rail", async ({
  names,
  browser,
}) => {
  const ben = apiWriter();
  const cy = apiWriter();
  const storyId = await ben.start(passageOf(1), names.ben);
  await cy.join(storyId, names.cy);
  await cy.write(storyId, passageOf(2), true);
  await ben.write(storyId, passageOf(3), true);
  await cy.write(storyId, passageOf(4), true);
  await ben.write(storyId, passageOf(5), true);
  const ana = await newWriter(browser, { width: 1280, height: 720 });
  await joinStory(ana, `/${storyId}`, names.ana);
  await ana.reload();
  const opening = ana.getByText(passageOf(1));
  // The story opens at its end.
  await expect(ana.getByText(passageOf(5))).toBeInViewport();
  await expect(opening).not.toBeInViewport();

  await ana.keyboard.press("Home");
  await expect(opening).toBeInViewport({ ratio: 1 });
  // A browser may scroll there over a moment.
  await expect
    .poll(async () => {
      const before = await topOf(opening);
      await ana.waitForTimeout(150);

      return (await topOf(opening)) - before;
    })
    .toBe(0);
  const atTheStart = await topOf(opening);

  const rail = ana.getByRole("complementary", { name: "About this story" });
  await rail.getByRole("button", { name: "Copy invite link" }).hover();
  await ana.mouse.wheel(0, 200);
  await expect.poll(async () => topOf(opening)).toBe(atTheStart - 200);
});

test("a writer who scrolls up to reread keeps their place while the writing bar changes", async ({
  names,
  browser,
}) => {
  const ana = apiWriter();
  const storyId = await ana.start(passageOf(1), names.ana);
  const ben = await newWriter(browser, PHONE);
  await joinStory(ben, `/${storyId}`, names.ben);
  await apiWriter().join(storyId, names.cy);
  const field = ben.getByRole("textbox", { name: "Your passage" });
  await field.focus();
  await field.pressSequentially("By morning the boats sat in the road. ".repeat(5));
  await expect(field).toBeInViewport();

  await ben.mouse.move(100, 200);
  await ben.mouse.wheel(0, -150);
  await expect.poll(async () => topOf(ben.getByText(passageOf(1)))).toBeGreaterThan(0);
  const readingAt = await topOf(ben.getByText(passageOf(1)));
  await ana.skip(storyId);
  await expect(
    ben.getByText("Your turn passed. Your text is kept for your next turn."),
  ).toBeVisible();

  expect(await topOf(ben.getByText(passageOf(1)))).toBe(readingAt);
  await expect(field).toBeFocused();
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

// A phone on its side leaves about 150 pixels above its keyboard, less than the page's two bars and
// a line of text take.
test("a phone on its side shows the line being typed above the bar, whatever the bar says", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, PHONE);
  const ben = await newWriter(browser, SIDEWAYS_PHONE);
  const inviteLink = await startStory(
    ana,
    names.ana,
    "The tide came in twice that night. ".repeat(7),
  );
  await joinStory(ben, inviteLink, names.ben);
  const add = ben.getByRole("button", { name: "Add to the story" });
  const room = 150;

  await ben.getByRole("button", { name: "Write your passage" }).click();
  await openKeyboard(ben, room);
  await expectCaretLineAbove(ben, add);
  await ben.keyboard.type("By morning the road was nowhere.");
  await expectCaretLineAbove(ben, add);

  await ben.route("**/passages", (route) => route.abort());
  await add.click();
  const error = ben.getByRole("alert").filter({ hasText: "Couldn’t add your passage." });
  await expectCaretLineAbove(ben, error);
  await expect.poll(async () => bottomOf(add)).toBeLessThanOrEqual(room);

  // With the keyboard gone, the page bar is back.
  await ben.getByRole("textbox", { name: "Your passage" }).blur();
  await openKeyboard(ben, 390);
  await expect(ben.getByRole("button", { name: /Story details$/ })).toBeInViewport({ ratio: 1 });
});

test("turning the phone keeps the line being typed in view", async ({ names, browser }) => {
  const ana = await newWriter(browser, PHONE);
  const ben = await newWriter(browser, PHONE);
  const inviteLink = await startStory(
    ana,
    names.ana,
    "The tide came in twice that night. ".repeat(7),
  );
  await joinStory(ben, inviteLink, names.ben);
  const add = ben.getByRole("button", { name: "Add to the story" });

  await ben.getByRole("button", { name: "Write your passage" }).click();
  await ben.keyboard.type("By morning the boats sat in the road. ".repeat(6));
  await expectCaretLineAbove(ben, add);
  await ben.setViewportSize(SIDEWAYS_PHONE);
  await expectCaretLineAbove(ben, add);
  await ben.setViewportSize(PHONE);
  await expectCaretLineAbove(ben, add);
});

test("the keyboard in a phone's browser covers neither the name field nor the button on the start and join pages", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, PHONE);
  const inviteLink = await startStory(ana, names.ana, "The tide came in twice that night.");
  const ben = await newWriter(browser, PHONE);
  const keyboardTop = 300;

  await ben.goto("/new-story");
  await ben.getByRole("textbox", { name: "Opening" }).fill("The boats sat in the road. ".repeat(9));
  await ben.getByRole("button", { name: "Add your name" }).click();
  await expectNameAboveKeyboard(ben, keyboardTop, "Agree and start");
  await ben.goto(inviteLink);
  await expectNameAboveKeyboard(ben, keyboardTop, "Agree and join");
});

test("a short phone screen keeps the name field above the dock as the dock grows", async ({
  names,
  page,
}) => {
  await page.setViewportSize(SHORT_PHONE);
  const ownName = page.waitForResponse((response) => response.url().endsWith("/api/users/me"));
  await page.goto("/new-story");
  await ownName;
  await page
    .getByRole("textbox", { name: "Opening" })
    .fill("The boats sat in the road. ".repeat(9));
  await page.getByRole("button", { name: "Add your name" }).click();
  const name = page.getByRole("textbox", { name: "Your name" });
  await expect(name).toBeFocused();
  await expectAboveDock(name);

  await name.fill(names.ana);
  await page.route("**/api/stories", (route) => route.abort());
  await page.getByRole("button", { name: "Agree and start" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expectAboveDock(name);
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
  await expectTurn(ben, MY_TURN);
  await ben.getByLabel("Your passage").fill("A porter walked the length");

  await skipTurn(cy);

  await expectTurn(ben, turnOf(names.cy));
  await expect(ben.getByLabel("Your passage")).toHaveValue("A porter walked the length");
  await expect(
    ben.getByText("Your turn passed. Your text is kept for your next turn."),
  ).toBeVisible();
  await expect(ben.getByRole("button", { name: "Add to the story" })).toBeDisabled();
  await expect(ben.getByRole("button", { name: "Suggest" })).toHaveCount(0);
});

async function expectNameAboveKeyboard(
  page: Page,
  keyboardTop: number,
  action: string,
): Promise<void> {
  const name = page.getByRole("textbox", { name: "Your name" });
  const button = page.getByRole("button", { name: action });
  await name.focus();
  await openKeyboard(page, keyboardTop);

  await expect.poll(async () => bottomOf(button)).toBeLessThanOrEqual(keyboardTop);
  await expect.poll(async () => bottomOf(name)).toBeLessThanOrEqual(await topOf(button));
  await expect(name).toBeInViewport({ ratio: 1 });
}

/** The caret must be at the end of the draft. */
async function expectCaretLineAbove(page: Page, below: Locator): Promise<void> {
  const field = page.getByRole("textbox", { name: "Your passage" });
  const pageBar = page.getByLabel(/Story details$/);
  await expect
    .poll(async () => {
      const lineBottom = await field.evaluate((area) => {
        const lines = document.createElement("div");
        const { font, lineHeight, width, letterSpacing } = getComputedStyle(area);
        Object.assign(lines.style, { font, lineHeight, width, letterSpacing });
        lines.style.whiteSpace = "pre-wrap";
        lines.textContent = `${area instanceof HTMLTextAreaElement ? area.value : ""}\u200B`;
        document.body.append(lines);
        const { height } = lines.getBoundingClientRect();
        lines.remove();

        return area.getBoundingClientRect().top + height;
      });

      const barBottom = Math.max(0, await bottomOf(pageBar));

      return lineBottom - LINE_HEIGHT >= barBottom && lineBottom <= (await topOf(below));
    })
    .toBe(true);
}

/** The dock starts where the part of the page that scrolls ends. */
async function expectAboveDock(field: Locator): Promise<void> {
  await expect
    .poll(async () =>
      field.evaluate((input) => {
        let scroller = input.parentElement;
        while (scroller !== null && getComputedStyle(scroller).overflowY !== "auto") {
          scroller = scroller.parentElement;
        }

        return (
          input.getBoundingClientRect().bottom - (scroller?.getBoundingClientRect().bottom ?? 0)
        );
      }),
    )
    .toBeLessThanOrEqual(0);
  await expect(field).toBeInViewport({ ratio: 1 });
}

async function openKeyboard(page: Page, keyboardTop: number): Promise<void> {
  await page.evaluate((height) => {
    Object.defineProperty(VisualViewport.prototype, "height", { get: () => height });
    window.visualViewport?.dispatchEvent(new Event("resize"));
  }, keyboardTop);
}

const NEW = "New since you were here";

function passageOf(number: number): string {
  return `Passage ${number.toString()}. ${"The tide came in twice that night. ".repeat(7).trim()}`;
}

async function skipTurn(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Skip this turn" }).click();
  await pressOnceReady(page.getByRole("alertdialog").getByRole("button", { name: "Skip turn" }));
}

async function topOf(element: Locator): Promise<number> {
  return (await element.boundingBox())?.y ?? Number.NaN;
}

async function middleOf(element: Locator): Promise<number> {
  const box = await element.boundingBox();

  return box === null ? Number.NaN : box.y + box.height / 2;
}

async function bottomOf(element: Locator): Promise<number> {
  const box = await element.boundingBox();

  return box === null ? Number.POSITIVE_INFINITY : box.y + box.height;
}
