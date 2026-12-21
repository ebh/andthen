#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { API_LEVEL, API_LEVEL_HEADER } from "../../src/shared/apiLevel.ts";
import { DEVICE_TOKEN_HEADER } from "../../src/shared/deviceToken.ts";
import { storySteps, type StorySteps } from "../../testkit/storySteps.ts";
import { originOf, parseDevPorts, PORTS_FILE, type DevPorts } from "./devPorts.ts";
import { formatSeedOutput, isSeedState, runSeedPlan, seedPlan, SEED_STATES } from "./seedPlan.ts";

/**
 * `pnpm dev:seed <state>`: starts a story in one of the states in `seedPlan.ts` on the running
 * `pnpm dev` and prints the links that open it. Needs `pnpm dev` running in this folder.
 */

const state = process.argv[2];
if (!isSeedState(state)) {
  fail(`Usage: pnpm dev:seed <${SEED_STATES.join(" | ")}>`);
}

let ports: DevPorts;
try {
  ports = parseDevPorts(readFileSync(PORTS_FILE, "utf8"));
} catch {
  fail(`${PORTS_FILE} is missing or unreadable. Start \`pnpm dev\` in this folder first.`);
}

const newToken = (): string => randomBytes(32).toString("hex");

/** The story steps sent to the Worker with a device token of their own, as a store app sends them. */
function writerWith(deviceToken: string): StorySteps {
  return storySteps({
    origin: originOf(ports.worker),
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

const myToken = newToken();
// A display name is unique across all users, and the database keeps the users of earlier runs.
const tag = randomBytes(3).toString("hex");

try {
  const storyId = await runSeedPlan(
    seedPlan(state),
    { me: writerWith(myToken), other: writerWith(newToken()) },
    { me: `Dev me ${tag}`, other: `Dev other ${tag}` },
  );
  console.log(
    formatSeedOutput({
      state,
      storyId,
      proxyOrigin: originOf(ports.proxy),
      deviceToken: myToken,
    }),
  );
} catch (error) {
  fail(
    `Seeding failed. Is \`pnpm dev\` running, and is the database migrated (\`pnpm db:migrate:local\`)?\n${String(error)}`,
  );
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
