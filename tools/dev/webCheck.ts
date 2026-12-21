#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

import { openWriter, screenshotVariants, signIn } from "../../testkit/browserWriters.ts";
import {
  clerkTestUserApi,
  readClerkSecretKey,
  requireTestKey,
  testUserEmail,
  withTestUser,
} from "./clerkUsers.ts";
import { originOf, parseDevPorts, PORTS_FILE } from "./devPorts.ts";
import { isSeedState, SEED_STATES } from "./seedPlan.ts";
import { seedStory, writerWith } from "./seedStory.ts";

/**
 * `pnpm dev:web <state>`: a signed-in web check of a seeded story, as a person would do by hand.
 * It seeds the story (`pnpm dev:seed` has the states), opens it in a real browser as the seeded
 * writer, signs that writer in as a Clerk test user made for this run, opens it again as a second
 * writer who joins, and screenshots the first writer's page at 375px and desktop width, light and
 * dark, into `~/Downloads`. The test user is deleted afterwards. Needs `pnpm dev` running in this
 * folder and the development `CLERK_SECRET_KEY` in `.dev.vars`.
 */

const state = process.argv[2];
if (!isSeedState(state)) {
  fail(`Usage: pnpm dev:web <${SEED_STATES.join(" | ")}>`);
}

const secretKey = tryRequireKey();
const ports = parseDevPorts(readPorts());
const origin = originOf(ports.proxy);
const outputDirectory = join(homedir(), "Downloads");
mkdirSync(outputDirectory, { recursive: true });

const seeded = await seedStory(state, ports);
const tag = randomBytes(3).toString("hex");
const name = `Web other ${tag}`;
const browser = await chromium.launch();

try {
  const { result: files, removed } = await withTestUser(
    clerkTestUserApi(secretKey),
    testUserEmail(`web-${tag}`),
    async ({ email }) => {
      const me = await openWriter(browser, { origin, deviceToken: seeded.deviceToken });
      await me.goto(`/${seeded.storyId}`);
      await waitForFirstWriterScreen(me);
      const second = await openSecondWriter(seeded.storyId, name);
      await signIn(me, email);
      await me.goto(`/${seeded.storyId}`);
      await waitForFirstWriterScreen(me);
      await second.getByRole("region", { name: "Turn" }).waitFor();

      return await screenshotVariants(me, outputDirectory, `web-${state}`);
    },
  );
  console.log(`Seeded a "${state}" story and opened it as two writers; the second is ${name}.`);
  for (const file of files) {
    console.log(`Screenshot: ${file}`);
  }
  console.log(removed ? "The test user is deleted." : "The test user is still listed in Clerk.");
  process.exitCode = removed ? 0 : 1;
} finally {
  await browser.close();
}

/** The seeded writer sees the story, or the offer to rejoin it in the `left` state. */
async function waitForFirstWriterScreen(page: Page): Promise<void> {
  const screen =
    state === "left"
      ? page.getByRole("button", { name: /^Rejoin as / })
      : page.getByRole("region", { name: "Turn" });
  await screen.waitFor();
}

/** A second writer who joins the story over the API, then opens it in a browser of their own. */
async function openSecondWriter(storyId: string, displayName: string): Promise<Page> {
  const deviceToken = randomBytes(32).toString("hex");
  await writerWith(originOf(ports.worker), deviceToken).join(storyId, displayName);
  const page = await openWriter(browser, { origin, deviceToken });
  await page.goto(`/${storyId}`);

  return page;
}

function tryRequireKey(): string {
  try {
    return requireTestKey(readClerkSecretKey());
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

function readPorts(): string {
  try {
    return readFileSync(PORTS_FILE, "utf8");
  } catch {
    return fail(`${PORTS_FILE} is missing. Start \`pnpm dev\` in this folder first.`);
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
