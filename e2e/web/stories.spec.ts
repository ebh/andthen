import { expect } from "@playwright/test";

import {
  MY_TURN,
  expectPageNotReloaded,
  expectTurn,
  joinStory,
  newWriter,
  startStory,
  storyText,
  tagPage,
  test,
  turnOf,
  pressOnceReady,
} from "./writers.ts";

test("a writer finds and switches between their stories without remembering a link", async ({
  names,
  browser,
}) => {
  const ana = await newWriter(browser);
  const firstLink = await startStory(ana, names.ana, "The lighthouse went dark at noon.");
  const secondLink = await startStory(ana, names.ana, "Rain fell on the empty market.");

  await ana.getByRole("link", { name: "Your stories", exact: true }).click();
  const stories = ana.getByRole("region", { name: "Your stories" });
  await expect(stories.getByRole("link")).toHaveCount(2);

  await stories.getByRole("link", { name: /lighthouse/ }).click();
  await expect(ana).toHaveURL(firstLink);
  await expect(storyText(ana)).toContainText("The lighthouse went dark at noon.");

  await ana.getByRole("link", { name: "Your stories", exact: true }).click();
  await stories.getByRole("link", { name: /empty market/ }).click();
  await expect(ana).toHaveURL(secondLink);
});

test("a writer who holds the turn can leave, the turn moves on live, and they can rejoin", async ({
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
  await tagPage(cy);

  await ben.getByRole("button", { name: "Leave story" }).click();
  const dialog = ben.getByRole("alertdialog", { name: "Leave this story?" });
  await expect(dialog).toContainText(new RegExp(`The turn passes to .?${names.cy}`));
  await pressOnceReady(dialog.getByRole("button", { name: "Leave story" }));

  await expect(ben.getByRole("heading", { name: "You left this story" })).toBeVisible();
  await expectTurn(cy, MY_TURN);
  await expectTurn(ana, turnOf(names.cy));
  await expect(cy.getByRole("list", { name: "Turn order" })).not.toContainText(names.ben);
  await expectPageNotReloaded(cy);

  await ben.goto(inviteLink);
  await expect(ben.getByRole("heading", { name: "You left this story" })).toBeVisible();
  await ben.getByRole("button", { name: `Rejoin as ${names.ben}` }).click();

  await expect(ben.getByRole("list", { name: "Turn order" })).toContainText(names.ben);
  await expect(cy.getByRole("list", { name: "Turn order" })).toContainText(names.ben);
});
