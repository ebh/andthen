import { randomBytes } from "node:crypto";

import type { Browser, Locator, Page } from "@playwright/test";
import { expect, test as base } from "@playwright/test";

import { API_LEVEL, API_LEVEL_HEADER } from "../../src/shared/apiLevel.ts";
import { DEVICE_TOKEN_HEADER } from "../../src/shared/deviceToken.ts";
import { storySteps, type StorySteps } from "../../testkit/storySteps.ts";
import { E2E_PORT } from "./server.ts";

interface Viewport {
  width: number;
  height: number;
}

/** A phone-sized screen, below the width where the story page gains its authors margin. */
export const PHONE: Viewport = { width: 375, height: 800 };

/**
 * A writer is a page in its own browser context, so it has its own cookie jar: one context is one
 * participant. Each test starts its own story, so tests never share state.
 */
export async function newWriter(browser: Browser, viewport?: Viewport): Promise<Page> {
  const context = await browser.newContext(viewport === undefined ? {} : { viewport });

  return context.newPage();
}

interface WriterNames {
  ana: string;
  ben: string;
  cy: string;
}

/**
 * A test that takes `names` gets display names no other test uses. A name is unique across all
 * users, and every test shares one database, so the names carry a tag made from the test's ID and
 * retry. A fixture, because only a running test has an ID to make the tag from.
 */
export const test = base.extend<{ names: WriterNames }>({
  // Playwright reads the fixtures a callback uses from its first parameter, so it must destructure.
  // oxlint-disable-next-line no-empty-pattern
  names: async ({}, use, testInfo) => {
    const tag = `${testInfo.testId.slice(-8)}${String(testInfo.retry)}`;
    await use({ ana: `Ana ${tag}`, ben: `Ben ${tag}`, cy: `Cy ${tag}` });
  },
});

/**
 * A writer with no browser: the story steps sent to the e2e server with a device token of their
 * own, as a store app sends them. Use it for a writer whose pages the test never looks at. A user
 * names themselves once, so only the writer's first `start` or `join` takes a name.
 */
export function apiWriter(): StorySteps {
  const deviceToken = randomBytes(32).toString("hex");

  return storySteps({
    origin: `http://localhost:${E2E_PORT.toString()}`,
    send: async (request) =>
      fetch(request.url, {
        method: request.method,
        headers: {
          ...Object.fromEntries(request.headers),
          [DEVICE_TOKEN_HEADER]: deviceToken,
          [API_LEVEL_HEADER]: API_LEVEL.toString(),
        },
        body: request.method === "GET" ? null : await request.text(),
      }),
  });
}

/** Starts a story and returns its invite link. */
export async function startStory(page: Page, name: string, opening: string): Promise<string> {
  await page.goto("/");
  await fillNameIfAsked(page, name, page.getByLabel("Opening passage", { exact: true }));
  await page.getByLabel("Opening passage", { exact: true }).fill(opening);
  await page.getByRole("button", { name: "Start the story" }).click();

  await expect(page).toHaveURL(/\/[a-z0-9]{5}$/);
  await expect(storyText(page)).toContainText(opening);

  return page.getByLabel("Invite link").inputValue();
}

export async function joinStory(page: Page, inviteLink: string, name: string): Promise<void> {
  await page.goto(inviteLink);
  await fillNameIfAsked(page, name, page.getByRole("heading", { name: "Join this story" }));
  await page.getByRole("button", { name: "Join" }).click();

  // The turn order marks the joiner "(you)", or "(you have the turn)", only once the join has gone through.
  await openSheet(page);
  await expect(page.getByRole("list", { name: "Turn order" })).toContainText(
    new RegExp(`${name} \\(you( have the turn)?\\)`),
  );
  await closeSheet(page);
}

/**
 * A user names themselves once, so only a writer's first story or join asks for a name. The form
 * waits for the Worker's answer before it shows the field, so the field is checked once the form
 * is on screen and that answer is in.
 */
async function fillNameIfAsked(page: Page, name: string, form: Locator): Promise<void> {
  await expect(form).toBeVisible();
  await expect(page.getByText("Loading…")).toHaveCount(0);
  const field = page.getByLabel("Your name");
  if ((await field.count()) > 0) {
    await field.fill(name);
  }
}

export async function addPassage(
  page: Page,
  text: string,
  { newParagraph = false }: { newParagraph?: boolean } = {},
): Promise<void> {
  await page.getByLabel("Your passage").fill(text);
  if (newParagraph) {
    await page.getByText("New paragraph", { exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "New paragraph" })).toBeChecked();
  }
  await page.getByRole("button", { name: "Add to the story" }).click();

  await expect(storyText(page)).toContainText(text);
}

/** Presses the writers' row, which opens the story sheet. */
export async function openSheet(page: Page): Promise<void> {
  await turnBanner(page).getByRole("button").click();
  await expect(page.getByRole("heading", { name: "The story" })).toBeVisible();
}

/** Escape closes the sheet and returns focus to the row that opened it. */
export async function closeSheet(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "The story" })).toHaveCount(0);
  await expect(turnBanner(page).getByRole("button")).toBeFocused();
}

/** On a phone, Show authors is in the settings sheet, which the gear at the top right opens. */
export async function setShowAuthors(page: Page, show: boolean): Promise<void> {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByLabel("Show authors").setChecked(show);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Settings" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Settings" })).toBeFocused();
}

export function turnBanner(page: Page): Locator {
  return page.getByRole("region", { name: "Turn" });
}

export function storyText(page: Page): Locator {
  return page.getByRole("region", { name: "The story so far" });
}

/**
 * Tags the running page. A reload or navigation wipes the tag, so a test that still finds it knows
 * the page changed on its own, which is what a live update is.
 */
export async function tagPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.assign(window, { notReloaded: true });
  });
}

export async function expectPageNotReloaded(page: Page): Promise<void> {
  expect(await page.evaluate(() => "notReloaded" in window)).toBe(true);
}
