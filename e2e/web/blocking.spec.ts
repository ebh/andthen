import { expect, type Page } from "@playwright/test";

import { apiWriter, joinStory, newWriter, storyText, test } from "./writers.ts";

const DESKTOP = { width: 1280, height: 800 };
const HIDDEN_PASSAGE = /^Hidden passage\. You blocked /;

test("a writer blocks another, sees their passages hidden in every story after a reload, and unblocks them", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser, DESKTOP);
  const ben = apiWriter();
  const firstOpening = "A boat drifted in with no one aboard.";
  const secondOpening = "The clock struck thirteen.";
  const firstLink = `/${await ben.start(firstOpening, names.ben)}`;
  const secondLink = `/${await ben.start(secondOpening)}`;
  await joinStory(ana, firstLink, names.ana);
  await joinStory(ana, secondLink, names.ana);
  await ana.goto(firstLink);
  await expect(storyText(ana)).toContainText(firstOpening);

  await storyText(ana)
    .getByRole("button", { name: `${names.ben}, passage 1` })
    .click();
  await ana.getByRole("button", { name: /^Block/ }).click();

  await expect(ana.getByRole("button", { name: HIDDEN_PASSAGE })).toHaveCount(1);
  await expectNoTextInPage(ana, firstOpening);

  // A real load reads the block list from the server, and it covers a story it was not made in.
  await ana.reload();
  await expect(ana.getByRole("button", { name: HIDDEN_PASSAGE })).toHaveCount(1);
  await expectNoTextInPage(ana, firstOpening);
  await ana.goto(secondLink);
  await expect(ana.getByRole("button", { name: HIDDEN_PASSAGE })).toHaveCount(1);
  await expectNoTextInPage(ana, secondOpening);

  await storyText(ana)
    .getByRole("button", { name: `${names.ben}, passage 1` })
    .click();
  await ana.getByRole("button", { name: /^Unblock/ }).click();
  await expect(storyText(ana)).toContainText(secondOpening);
  await expect(ana.getByRole("button", { name: HIDDEN_PASSAGE })).toHaveCount(0);
});

// The real text must be gone from the page itself, not only hidden by CSS, so this reads the HTML.
async function expectNoTextInPage(page: Page, text: string): Promise<void> {
  await expect.poll(() => page.content()).not.toContain(text);
}
