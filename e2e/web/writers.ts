import { randomBytes } from "node:crypto";

import type { Browser, Locator, Page } from "@playwright/test";
import { expect, test as base } from "@playwright/test";

import { EARLY_PRESS_MS } from "../../src/client/hooks/useIgnoreEarlyPress.ts";
import { API_LEVEL, API_LEVEL_HEADER } from "../../src/shared/apiLevel.ts";
import { DEVICE_TOKEN_HEADER } from "../../src/shared/deviceToken.ts";
import { currentVersion } from "../../src/shared/legalDocuments.ts";
import { deviceTokenCookie } from "../../testkit/browserWriters.ts";
import { storySteps, type StorySteps } from "../../testkit/storySteps.ts";
import { e2ePort } from "../../tools/dev/e2ePort.ts";

interface Viewport {
  width: number;
  height: number;
}

/** A phone-sized screen, where one slim bar tells the turn and opens the story's details. */
export const PHONE: Viewport = { width: 375, height: 800 };

/**
 * A writer is a page in its own browser context, so it has its own cookie jar: one context is one
 * participant. Each test starts its own story, so tests never share state. With the `deviceToken` of
 * an `apiWriter`, the page is that writer's from its first request.
 */
export async function newWriter(
  browser: Browser,
  viewport?: Viewport,
  deviceToken?: string,
): Promise<Page> {
  const context = await browser.newContext(viewport === undefined ? {} : { viewport });
  if (deviceToken !== undefined) {
    await context.addCookies([deviceTokenCookie(e2eOrigin(), deviceToken)]);
  }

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
 * own, as a store app sends them. Use it for a writer whose pages the test never looks at, or give
 * `newWriter` the same token to open their pages. A user names themselves once, so only the
 * writer's first `start` or `join` takes a name.
 */
export function apiWriter(deviceToken = newDeviceToken()): StorySteps {
  return storySteps({
    origin: e2eOrigin(),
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

export function newDeviceToken(): string {
  return randomBytes(32).toString("hex");
}

function e2eOrigin(): string {
  return `http://localhost:${e2ePort(process.env).toString()}`;
}

/**
 * Accepts the terms of service for the page's writer, from the page so that it goes with the
 * writer's cookie. For tests of anything but the terms page.
 */
async function acceptTerms(page: Page): Promise<void> {
  const status = await page.evaluate(
    async ({ headers, body }) =>
      (await fetch("/api/users/me/legal-document-acceptances", { method: "POST", headers, body }))
        .status,
    {
      headers: { "Content-Type": "application/json", [API_LEVEL_HEADER]: API_LEVEL.toString() },
      body: JSON.stringify({
        legalDocumentId: "terms-of-service",
        version: currentVersion("terms-of-service").version,
      }),
    },
  );
  expect(status).toBe(201);
}

/** Starts a story and returns its invite link. */
export async function startStory(page: Page, name: string, opening: string): Promise<string> {
  const ownName = page.waitForResponse((response) => response.url().endsWith("/api/users/me"));
  await page.goto("/new-story");
  await ownName;
  await writeOpening(page, name, opening);

  await expect(page).toHaveURL(/\/[a-z0-9]{5}$/);
  await expect(storyText(page)).toContainText(opening);

  return page.url();
}

/** Presses a button that ignores a press in its first moment, once that has passed. */
export async function pressOnceReady(button: Locator): Promise<void> {
  await expect(button).toBeVisible();
  await button.page().waitForTimeout(EARLY_PRESS_MS);
  await button.click();
}

/** Fills in the start page and sends it. Only a writer's first story or join asks for a name. */
export async function writeOpening(page: Page, name: string, opening: string): Promise<void> {
  await acceptTerms(page);
  await page.getByRole("textbox", { name: "Opening" }).fill(opening);
  await page.getByRole("button", { name: /^(Add your name|Agree and start)$/ }).click();
  const field = page.getByLabel("Your name");
  await expect(field.or(storyText(page))).toBeVisible();
  if (await field.isVisible()) {
    await field.fill(name);
    await page.getByRole("button", { name: "Agree and start" }).click();
  }
}

export async function joinStory(page: Page, inviteLink: string, name: string): Promise<void> {
  await page.goto(inviteLink);
  await acceptTerms(page);
  await fillNameIfAsked(page, name, page.getByRole("heading", { name: "Join this story" }));
  await page.getByRole("button", { name: "Agree and join" }).click();

  await expect(storyText(page)).toBeVisible();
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

/** Presses the bar at the top of a phone, which opens the story's details over the page. */
export async function openDetails(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Story details$/ }).click();
  await expect(page.getByRole("heading", { name: "The story" })).toBeVisible();
}

/** Whose turn it is: a heading beside the story on a wide screen, the bar at the top on a phone. */
export function turnLine(page: Page): Locator {
  return page
    .getByRole("complementary", { name: "About this story" })
    .getByRole("heading", { level: 2 })
    .or(page.getByRole("button", { name: /Story details$/ }));
}

export const MY_TURN = /^It’s your turn/;

/** A right-to-left name sits between marks that keep its direction to itself, which `.?` stands for. */
export function turnOf(name: string): RegExp {
  return new RegExp(`^It’s .?${name}.?’s turn`);
}

export async function expectTurn(page: Page, whose: RegExp): Promise<void> {
  await expect(turnLine(page)).toHaveAccessibleName(whose);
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
