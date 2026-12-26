import { expect, type Page } from "@playwright/test";

import { reportsResponseSchema } from "../../src/shared/moderationApi.ts";
import { e2ePort } from "../../tools/dev/e2ePort.ts";
import { E2E_MODERATION_SECRET } from "./server.ts";
import {
  PHONE,
  expectPageNotReloaded,
  joinStory,
  newWriter,
  startStory,
  storyText,
  tagPage,
  test,
} from "./writers.ts";

const DESKTOP = { width: 1280, height: 800 };
const REMOVED = "This passage was removed.";

test("a reported passage that is removed goes from every open page, and a suspended writer is taken out", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, DESKTOP);
  const ben = await newWriter(browser, PHONE);
  const opening = "A letter arrived with no stamp on it.";
  const link = await startStory(ana, names.ana, opening);
  await joinStory(ben, link, names.ben);
  await tagPage(ana);
  await tagPage(ben);

  await storyText(ben).getByText(opening).click();
  await ben.getByRole("button", { name: `More for ${names.ana}` }).click();
  await ben.getByRole("menuitem", { name: "Report" }).click();
  await ben.getByRole("button", { name: "Something else that breaks the rules" }).click();
  await expect(ben.getByText("Report sent.").first()).toBeVisible();

  const report = await openReportIn(link);
  await moderate(`passages/${report.passageId}/remove`);

  await Promise.all([ana, ben].map((page) => expectRemoved(page, opening)));

  await moderate(`users/${report.authorId}/suspend`);

  await expect(ana.getByRole("heading", { name: "You’re no longer in this story" })).toBeVisible();
  await expect(ana.getByRole("link", { name: "support@andthen.page" })).toBeVisible();
  await expect(ana.getByRole("button", { name: /ejoin/ })).toHaveCount(0);
});

/** The story redraws without a reload, on the server's word over the live connection. */
async function expectRemoved(page: Page, text: string): Promise<void> {
  await expect(storyText(page).getByRole("img", { name: REMOVED })).toBeVisible();
  await expect(storyText(page)).not.toContainText(text);
  await expectPageNotReloaded(page);
}

function moderator(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`http://localhost:${e2ePort(process.env).toString()}/api/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${E2E_MODERATION_SECRET}`,
      "Content-Type": "application/json",
    },
  });
}

/** The open report of a passage in the story at `link`. Every test shares one database. */
async function openReportIn(link: string) {
  const response = await moderator("reports");
  const { reports } = reportsResponseSchema.parse(await response.json());
  const report = reports
    .filter((open) => "passageId" in open)
    .find(({ storyId }) => link.endsWith(`/${storyId}`));
  if (report === undefined) {
    throw new Error("The report is not open.");
  }

  return report;
}

async function moderate(path: string): Promise<void> {
  expect((await moderator(path, { method: "POST", body: "{}" })).ok).toBe(true);
}
