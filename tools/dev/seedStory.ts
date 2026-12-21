import { randomBytes } from "node:crypto";

import { API_LEVEL, API_LEVEL_HEADER } from "../../src/shared/apiLevel.ts";
import { DEVICE_TOKEN_HEADER } from "../../src/shared/deviceToken.ts";
import { storySteps, type StorySteps } from "../../testkit/storySteps.ts";
import { originOf, type DevPorts } from "./devPorts.ts";
import { runSeedPlan, seedPlan, type SeedState } from "./seedPlan.ts";
import { assertAnswers } from "./serverProbe.ts";

/** A story seeded on a running `pnpm dev`, and who to open it as. */
export interface SeededStory {
  storyId: string;
  /** The device token of "me", the writer the state is seen as. */
  deviceToken: string;
  /** The display names the plan gave its two writers. */
  names: { me: string; other: string };
}

const newToken = (): string => randomBytes(32).toString("hex");

/** The story steps sent to the Worker with a device token of their own, as a store app sends them. */
export function writerWith(origin: string, deviceToken: string): StorySteps {
  return storySteps({
    origin,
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

/** Starts a story in `state` on the Worker `ports` names. Throws when the Worker refuses a step. */
export async function seedStory(state: SeedState, ports: DevPorts): Promise<SeededStory> {
  const origin = originOf(ports.worker);
  // A `.local/ports.json` left by a `pnpm dev` that was killed names a Worker that is gone.
  await assertAnswers("Worker", origin, "/api/health");
  const deviceToken = newToken();
  // A display name is unique across all users, and the database keeps the users of earlier runs.
  const tag = randomBytes(3).toString("hex");
  const names = { me: `Dev me ${tag}`, other: `Dev other ${tag}` };
  const storyId = await runSeedPlan(
    seedPlan(state),
    { me: writerWith(origin, deviceToken), other: writerWith(origin, newToken()) },
    names,
  );

  return { storyId, deviceToken, names };
}
