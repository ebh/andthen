import { describe, expect, it } from "vitest";

import type { StorySteps } from "../../testkit/storySteps.ts";
import {
  formatSeedOutput,
  isSeedState,
  LONG_STORY_PASSAGES,
  runSeedPlan,
  seedPlan,
  SEED_STATES,
  type SeedActor,
} from "./seedPlan.ts";

/** Records each call as "<actor>: <call>" in one shared log. */
function recordingWriters(log: string[]): Record<SeedActor, StorySteps> {
  const writer = (actor: SeedActor): StorySteps => ({
    acceptTerms: () => Promise.resolve(),
    start: (opening, name) => {
      log.push(`${actor}: start ${opening.slice(0, 8)} as ${name ?? "-"}`);

      return Promise.resolve("abc12");
    },
    join: (storyId, name) => {
      log.push(`${actor}: join ${storyId} as ${name ?? "-"}`);

      return Promise.resolve("p1");
    },
    write: (storyId, text, startsParagraph) => {
      log.push(`${actor}: write ${text.slice(-3)} ${String(startsParagraph)}`);

      return Promise.resolve("w1");
    },
    leave: (storyId) => {
      log.push(`${actor}: leave ${storyId}`);

      return Promise.resolve();
    },
    skip: () => Promise.reject(new Error("not used")),
    read: () => Promise.reject(new Error("not used")),
  });

  return { me: writer("me"), other: writer("other") };
}

const NAMES = { me: "Me 1", other: "Other 1" };

describe("seedPlan", () => {
  // Pins who writes what for each state. The turn passes over the last contributor, so these
  // sequences are what make me the holder, or not. Without it a state could silently land
  // on the other writer's turn.
  it.each([
    ["holder", ["other:start", "me:join"]],
    ["not-holder", ["other:start", "me:join", "me:write"]],
    ["left", ["other:start", "me:join", "me:leave"]],
  ] as const)("plans the %s state", (state, expected) => {
    expect(seedPlan(state).map((step) => `${step.actor}:${step.kind}`)).toEqual(expected);
  });

  it("plans a long story of alternating writers that ends with my turn", () => {
    const writes = seedPlan("long").filter((step) => step.kind === "write");

    expect(writes).toHaveLength(LONG_STORY_PASSAGES);
    expect(writes.map((step) => step.actor).slice(0, 4)).toEqual(["me", "other", "me", "other"]);
    expect(writes.at(-1)?.actor).toBe("other");
    expect(writes.filter((step) => step.startsParagraph)).toHaveLength(LONG_STORY_PASSAGES / 5);
  });

  it("recognises exactly the four state names", () => {
    expect([...SEED_STATES]).toEqual(["holder", "not-holder", "long", "left"]);
    expect(isSeedState("holder")).toBe(true);
    expect(isSeedState("waiting")).toBe(false);
    expect(isSeedState(undefined)).toBe(false);
  });
});

describe("runSeedPlan", () => {
  // Pins that each step goes to its own actor, in order, and that a writer is named only on their
  // first step: the server refuses a name from a user who has one.
  it("sends each step as its actor and names a writer once", async () => {
    const log: string[] = [];

    const storyId = await runSeedPlan(seedPlan("not-holder"), recordingWriters(log), NAMES);

    expect(storyId).toBe("abc12");
    expect(log).toEqual([
      "other: start It began as Other 1",
      "me: join abc12 as Me 1",
      "me: write (1) false",
    ]);
  });

  it("refuses a plan that acts before the story starts", async () => {
    await expect(
      runSeedPlan([{ actor: "me", kind: "join" }], recordingWriters([]), NAMES),
    ).rejects.toThrow("start the story");
  });

  it("refuses a plan with no steps", async () => {
    await expect(runSeedPlan([], recordingWriters([]), NAMES)).rejects.toThrow("never started");
  });
});

describe("formatSeedOutput", () => {
  it("lists the web link, the app link and the token", () => {
    const token = "ab".repeat(32);

    const output = formatSeedOutput({
      state: "holder",
      storyId: "abc12",
      proxyOrigin: "http://localhost:5173",
      deviceToken: token,
    });

    expect(output).toContain(`Web:          http://localhost:5173/abc12?devDeviceToken=${token}`);
    expect(output).toContain(`App:          andthen://abc12?devDeviceToken=${token}`);
    expect(output).toContain(`Device token: ${token}`);
    expect(output).toContain('"holder"');
  });
});
