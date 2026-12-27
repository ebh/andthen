import { expect, type Browser, type Page } from "@playwright/test";
import { z } from "zod";

import {
  PHONE,
  apiWriter,
  joinStory,
  newDeviceToken,
  newWriter,
  storyText,
  test,
} from "./writers.ts";

const REPLY_DELAY_MS = 300;
const OPENING = "The lighthouse went dark at noon.";
/** Enough to make the home page longer than a short window, whatever else it shows. */
const OTHER_OPENINGS = [
  "Rain fell on the empty market.",
  "The kettle boiled in a dark house.",
  "A letter came for the last tenant.",
  "Snow covered the tracks by morning.",
  "The ferry sounded its horn twice.",
] as const;

const framesSchema = z.array(z.array(z.object({ words: z.string(), place: z.string() })));

// What is wrong for one frame is what a person sees as a flash, and only a real browser paints
// frames. These look at every frame while a reader goes to and fro, with replies that take a while.
for (const { name, viewport } of [
  { name: "a laptop", viewport: { width: 1440, height: 800 } },
  { name: "a wide screen", viewport: { width: 1728, height: 1000 } },
  { name: "a narrow window", viewport: { width: 900, height: 800 } },
  { name: "a phone", viewport: PHONE },
]) {
  test(`on ${name} the top of the page holds still from the home page to a story and back`, async ({
    names,
    browser,
  }) => {
    const storyId = await apiWriter().start(OPENING, names.ben);
    const page = await newWriter(browser, viewport);
    await joinStory(page, `/${storyId}`, names.ana);
    await page.goto("/");
    await expectHome(page);
    await slowReplies(page);
    await watchFrames(page);

    await openStory(page);
    await openHome(page);
    await page.goBack();
    await expectStory(page);
    await page.goForward();
    await expectHome(page);

    await expectHeldStill(page);
  });

  test(`on ${name} the top of the page holds still from a story to the home page and back`, async ({
    names,
    browser,
  }) => {
    const storyId = await apiWriter().start(OPENING, names.ben);
    const page = await newWriter(browser, viewport);
    await joinStory(page, `/${storyId}`, names.ana);
    // A fresh load, so the home page has nothing of its own to show yet.
    await page.goto(`/${storyId}`);
    await expectStory(page);
    await slowReplies(page);
    await watchFrames(page);

    await openHome(page);
    await openStory(page);

    await expectHeldStill(page);
  });
}

test("the wordmark holds still from a page with little on it to the home page", async ({
  names,
  browser,
}) => {
  const storyId = await apiWriter().start(OPENING, names.ben);
  const page = await newWriter(browser, PHONE);
  await joinStory(page, `/${storyId}`, names.ana);
  await page.goto("/no/such-page");
  // The page is drawn after it loads, and its fonts are asked for only then.
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await slowReplies(page);
  await watchFrames(page);

  await openHome(page);

  expect(placesOf(await framesSeen(page), "And then…", ["gone"])).toHaveLength(1);
});

test.describe("a reader part way down the home page", () => {
  test("comes back from a story to the same place", async ({ names, browser }) => {
    const { page, left } = await scrolledHome(browser, names);
    await openStory(page);

    await page.goBack();
    await expectHome(page);

    expect(await storyInList(page).boundingBox()).toEqual(left);
  });

  test("comes back to it once the page is long enough", async ({ names, browser }) => {
    const { page, left } = await scrolledHome(browser, names);
    await openStory(page);
    // Stands in for a list that comes up after the rest of the page, which is too short without it.
    const noList = await page.addStyleTag({ content: "[role=region] { display: none }" });

    await page.goBack();
    await expect(page.getByRole("link", { name: "Start a story" })).toBeVisible();
    await noList.evaluate((style) => {
      style.parentNode?.removeChild(style);
    });

    await expect.poll(() => storyInList(page).boundingBox()).toEqual(left);
  });
});

/** Opens a home page too long for its window, and scrolls it until `OPENING` is near the top. */
async function scrolledHome(browser: Browser, names: { ana: string; ben: string }) {
  const deviceToken = newDeviceToken();
  const ana = apiWriter(deviceToken);
  const ben = apiWriter();
  const [firstOther, ...others] = OTHER_OPENINGS;
  await ana.join(await ben.start(firstOther, names.ben), names.ana);
  await Promise.all(others.map(async (opening) => ana.join(await ben.start(opening))));
  // Last, as the story with the newest passage is listed first, with the others under it.
  await ana.join(await ben.start(OPENING));
  const page = await newWriter(browser, { width: PHONE.width, height: 400 }, deviceToken);
  await page.goto("/");
  await expectHome(page);
  const atTheTop = await storyInList(page).boundingBox();
  await storyInList(page).evaluate((link) => {
    // Clear of the top bar: a click on a link under it scrolls the page before it lands.
    link.style.scrollMarginTop = "80px";
    link.scrollIntoView({ block: "start" });
  });
  const left = await storyInList(page).boundingBox();
  expect(left).not.toEqual(atTheTop);

  return { page, left };
}

test("the way back from a story lists it as the reader left it", async ({ names, browser }) => {
  const storyId = await apiWriter().start(OPENING, names.ben);
  const page = await newWriter(browser);
  await joinStory(page, `/${storyId}`, names.ana);
  await openHome(page);
  await expect(storyInList(page)).toContainText("Your turn");
  await openStory(page);
  await page.getByLabel("Your passage").fill("A boat drifted in.");
  await page.getByRole("button", { name: "Add to the story" }).click();
  await expect(storyText(page)).toContainText("A boat drifted in.");

  // With the list's own reply held back, the page can only say what the story said.
  await page.route("**/api/stories", () => undefined);
  await openHome(page);

  await expect(storyInList(page)).toContainText(`${names.ben}’s turn`);
});

function storyInList(page: Page) {
  return page
    .getByRole("region", { name: "Your stories" })
    .getByRole("listitem")
    .getByRole("link", { name: OPENING });
}

async function openStory(page: Page): Promise<void> {
  await storyInList(page).click();
  await expectStory(page);
}

async function openHome(page: Page): Promise<void> {
  await page.getByRole("link", { name: "And then…" }).click();
  await expectHome(page);
}

async function expectStory(page: Page): Promise<void> {
  await expect(storyText(page)).toContainText(OPENING);
}

async function expectHome(page: Page): Promise<void> {
  await expect(storyInList(page)).toBeVisible();
}

async function slowReplies(page: Page): Promise<void> {
  await page.route("**/api/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, REPLY_DELAY_MS));
    await route.continue();
  });
}

/** From now on, notes in each frame what can be seen of the words that must not move or appear. */
async function watchFrames(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const frames: unknown[] = [];
    const look = (): void => {
      frames.push(
        // The composer's placeholder has the same words as the wordmark, and is hidden this way.
        [...document.querySelectorAll("h1, h2, p:not([aria-hidden=true]), a:not(h1 a, :has(p))")]
          .filter((element) => element.checkVisibility({ opacityProperty: true }))
          .map((element) => {
            const { x, y } = element.getBoundingClientRect();

            return { words: element.textContent, place: `${x.toFixed(1)},${y.toFixed(1)}` };
          }),
      );
      requestAnimationFrame(look);
    };
    look();
    Object.assign(window, { frames });
  });
}

type Frames = z.infer<typeof framesSchema>;

async function framesSeen(page: Page): Promise<Frames> {
  return framesSchema.parse(await page.evaluate(() => ("frames" in window ? window.frames : null)));
}

/** Each place the words were in, and `gone` for a frame without them. */
function placesOf(frames: Frames, words: string, gone: string[] = []): string[] {
  const places = frames.flatMap((frame) => {
    const seen = frame.filter((text) => text.words === words);

    return seen.length === 0 ? gone : seen.map(({ place }) => place);
  });

  return [...new Set(places)];
}

/** Checks that the wordmark was in one place in every frame, and that no wait was announced. */
async function expectHeldStill(page: Page): Promise<void> {
  const frames = await framesSeen(page);

  expect(placesOf(frames, "And then…", ["gone"])).toEqual([expect.stringMatching(/^\d/)]);
  expect(placesOf(frames, "Loading…")).toEqual([]);
  expect(placesOf(frames, "Opening the story…")).toEqual([]);
  // The way to start a story shows in some frames only, but never in two places.
  expect(placesOf(frames, "Start a story").length).toBeLessThanOrEqual(1);
}
