#!/usr/bin/env node
import { readFileSync } from "node:fs";

import { originOf, parseDevPorts, PORTS_FILE, type DevPorts } from "./devPorts.ts";
import { formatSeedOutput, isSeedState, SEED_STATES } from "./seedPlan.ts";
import { seedStory } from "./seedStory.ts";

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

try {
  const { storyId, deviceToken } = await seedStory(state, ports);
  console.log(
    formatSeedOutput({ state, storyId, proxyOrigin: originOf(ports.proxy), deviceToken }),
  );
} catch (error) {
  fail(
    `Seeding failed. Is the database migrated (\`pnpm db:migrate:local\`)?\n${error instanceof Error ? error.message : String(error)}`,
  );
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
