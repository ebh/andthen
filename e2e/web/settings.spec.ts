import { expect, type Locator, type Page, type Route } from "@playwright/test";

import {
  MY_TURN,
  PHONE,
  apiWriter,
  expectTurn,
  joinStory,
  newWriter,
  test,
  pressOnceReady,
} from "./writers.ts";

// Tall enough for the whole page: places are measured in the window, which a scroll would move.
const NARROW_PHONE = { width: 320, height: 1200 };
const DESK = { width: 1280, height: 800 };

// The one journey through a withdrawal, against the real Worker.
test("a writer who stops AI suggestions is asked again before the next", async ({
  names,
  browser,
}) => {
  const storyId = await apiWriter().start("The door had no handle.", names.ana);
  const ben = await newWriter(browser, PHONE);
  await joinStory(ben, `/${storyId}`, names.ben);
  await expectTurn(ben, MY_TURN);
  await askForSuggestions(ben);
  await pressOnceReady(ben.getByRole("button", { name: "Continue" }));
  await expect(ben.getByRole("list", { name: "Suggestions" })).toBeVisible();

  await ben.goto("/");
  await ben.getByRole("link", { name: "Settings" }).click();
  await ben.getByRole("button", { name: "Stop using AI suggestions" }).click();
  await expect(stopped(ben)).toBeFocused();
  await ben.getByRole("link", { name: "Your stories" }).click();
  await expect(ben.getByRole("link", { name: "Settings" })).toBeFocused();

  await ben.goto(`/${storyId}`);
  await askForSuggestions(ben);
  await expect(ben.getByRole("heading", { name: "Send story text to AI?" })).toBeVisible();
});

async function askForSuggestions(page: Page): Promise<void> {
  await page.getByLabel("Your passage").focus();
  await page.getByRole("button", { name: "Suggest" }).click();
}

/** Scrolls `target` to the top, then gives whatever would scroll the page back the time to do it. */
async function scrollToAndWait(target: Locator): Promise<void> {
  await target.evaluate(async (element) => {
    element.scrollIntoView({ block: "start" });
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
}

function stopped(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: "You’ve stopped using AI suggestions." });
}

// The one journey through a change of name, against the real Worker: a clash on joining, then Settings.
test("a writer takes another name where theirs is taken, then one for every story", async ({
  names,
  browser,
}) => {
  const other = await apiWriter().start("The bell rang once.", names.cy);
  const taken = await apiWriter().start("The door had no handle.", names.ben);
  const ben = await newWriter(browser, PHONE);
  await joinStory(ben, `/${other}`, names.ben);
  await ben.goto(`/${taken}`);
  await pressOnceReady(ben.getByRole("button", { name: "Agree and join" }));
  const name = ben.getByRole("textbox", { name: "Your name" });
  await expect(name).toBeFocused();
  await name.fill(names.ana);

  // A short window, as an open keyboard leaves: the page scrolls past the field to what is under the
  // choices, and stays there.
  await ben.setViewportSize({ width: PHONE.width, height: 420 });
  await expect(name).toBeFocused();
  const underChoices = ben.getByRole("link", { name: "copyright terms" });
  // Twice, as a wheel or a finger scrolls in many steps.
  await scrollToAndWait(underChoices);
  await scrollToAndWait(underChoices);
  await expect(underChoices).toBeInViewport({ ratio: 1 });
  await ben.setViewportSize(PHONE);
  await expect(ben.getByRole("radio", { name: "This story only" })).toBeChecked();
  await ben.getByRole("button", { name: "Agree and join" }).click();
  await expect(ben.getByLabel("Your passage")).toBeVisible();

  await ben.goto("/settings");
  await expect(ben.getByRole("group", { name: "Your name" })).toContainText(names.ben);
  await ben.getByRole("link", { name: "Change your name" }).click();
  await ben.getByRole("textbox", { name: "Your name" }).fill(names.cy);
  await ben.getByRole("button", { name: "Change my name" }).click();
  await expect(
    ben.getByText(`You’re now ${names.cy}. Your new stories will use it too.`),
  ).toBeFocused();
  await expect(ben.getByText("The bell rang once.")).toBeVisible();
  await expect(ben.getByText(`You’re still ${names.ben} here.`)).toBeVisible();

  await ben.getByRole("link", { name: "Back to Settings" }).click();
  await expect(ben.getByRole("group", { name: "Your name" })).toContainText(names.cy);
});

// A policy is a page of its own outside the app, so only a browser shows that Back is the way to it.
test("Back from a policy returns to its link in Settings", async ({ browser }) => {
  const page = await newWriter(browser);
  await page.goto("/settings");

  await page.getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL(/\/legal\/privacy-policy$/);
  await page.goBack();

  await expect(page.getByRole("link", { name: "Privacy policy" })).toBeFocused();
});

// The second tap of a double tap lands on whatever page has opened by then, where the first one did.
for (const [size, viewport] of Object.entries({
  "narrow phone": NARROW_PHONE,
  phone: PHONE,
  tablet: { width: 768, height: 1024 },
  desk: DESK,
})) {
  test(`a double tap between home and Settings opens one page on a ${size}`, async ({
    browser,
  }) => {
    const page = await newWriter(browser, viewport);
    const settings = page.getByRole("link", { name: "Settings" });
    const yourStories = page.getByRole("link", { name: "Your stories" });
    await page.goto("/");

    await tapTwice(page, settings, yourStories);
    await expect(page).toHaveURL(/\/settings$/);
    await tapTwice(page, yourStories, settings);
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/new-story");
    await tapTwice(page, yourStories, settings);
    await expect(page).toHaveURL(/\/$/);
  });
}

/** Presses `link`, and the same place again once `opened`, which is on the next page, has come. */
async function tapTwice(page: Page, link: Locator, opened: Locator): Promise<void> {
  const box = await link.boundingBox();
  if (box === null) {
    throw new Error("The link has no place on the page.");
  }

  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await expect(opened).toBeVisible();
  await page.mouse.click(x, y);
  // A second page would open within this time, and nothing else says that none is coming.
  await page.waitForTimeout(300);
}

// A press meant for one control must never land on another that has just taken its place, which only a
// real layout can tell.
for (const [size, viewport] of Object.entries({
  "narrow phone": NARROW_PHONE,
  phone: PHONE,
  desk: DESK,
})) {
  test(`every control of Settings keeps a place of its own on a ${size}`, async ({ browser }) => {
    const page = await newWriter(browser, viewport);
    const load = await holdReplies(page, "**/api/users/me");
    const stop = await holdReplies(page, "**/api/users/me/suggestion-consent");
    const seen: Controls[] = [];

    await page.goto("/settings");
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    const suggestions = page.getByRole("group", { name: "AI suggestions" });
    await expect(suggestions.getByRole("status")).toHaveText("Loading…");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    seen.push(await controlsOf(page));
    // The page asks for the name, for the suggestions, and whether there is anything to delete.
    await load.reply({ status: 500, json: { error: "internal_error" } }, 3);
    await page.getByRole("button", { name: "Try again" }).hover();
    seen.push(await controlsOf(page));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("button", { name: "Loading…" })).toBeVisible();
    seen.push(await controlsOf(page));
    await load.reply({ json: { displayName: null, holdsData: true, suggestionConsent: true } });
    const stopButton = page.getByRole("button", { name: "Stop using AI suggestions" });
    await stopButton.hover();
    seen.push(await controlsOf(page));
    await stopButton.click();
    await expect(page.getByRole("button", { name: "Stopping…" })).toBeVisible();
    seen.push(await controlsOf(page));
    await stop.reply({ status: 500, json: { error: "internal_error" } });
    await expect(suggestions.getByRole("alert")).toBeVisible();
    seen.push(await controlsOf(page));
    await stopButton.click();
    await stop.reply({ status: 204 });
    await expect(stopped(page)).toBeVisible();
    seen.push(await controlsOf(page));

    const all = seen.flat();
    expect([...new Set(all.map(({ name }) => name))].toSorted()).toEqual([
      "And then…",
      "Change your name",
      "Privacy policy",
      "Sign in",
      "Stop using AI suggestions",
      "Terms of service",
      "Try again",
      "Your stories",
      "support@andthen.page",
    ]);
    const different = all.flatMap((one) => all.map((other) => ({ one, other })));
    for (const { one, other } of different) {
      if (one.name === other.name) {
        expect(one).toEqual(other);
      } else {
        expect(overlap(one, other), `${one.name} over ${other.name}`).toBe(false);
      }
    }
  });
}

interface Control {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

type Controls = Control[];

const RESTING_WORDS = new Map([
  ["Stopping…", "Stop using AI suggestions"],
  ["Loading…", "Try again"],
]);

/** The links and buttons on show. A button whose words change keeps one name here. */
async function controlsOf(page: Page): Promise<Controls> {
  const controls = await page.locator("a, button").filter({ visible: true }).all();

  return Promise.all(
    controls.map(async (control) => {
      const words = await control.innerText();
      const name = RESTING_WORDS.get(words) ?? words;
      const box = await control.boundingBox();
      if (box === null) {
        throw new Error(`${name} has no place on the page.`);
      }

      const { x, y, width, height } = box;

      return { name, x, y, width, height };
    }),
  );
}

function overlap(one: Control, other: Control): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

/** Holds each request for `url`. `reply` answers the oldest, one or more, once they are there. */
async function holdReplies(page: Page, url: string) {
  const held: Route[] = [];
  await page.route(url, (route) => {
    held.push(route);
  });

  return {
    reply: async (answer: { status?: number; json?: object }, count = 1): Promise<void> => {
      await expect.poll(() => held.length).toBeGreaterThanOrEqual(count);
      await Promise.all(held.splice(0, count).map((route) => route.fulfill(answer)));
    },
  };
}
