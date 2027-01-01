import type { StorySteps } from "../../testkit/storySteps.ts";
import { devAppLink, devWebLink } from "../../src/shared/devDeviceTokenLink.ts";

export const SEED_STATES = ["holder", "not-holder", "long", "left"] as const;

export type SeedState = (typeof SEED_STATES)[number];

export function isSeedState(value: string | undefined): value is SeedState {
  return SEED_STATES.some((state) => state === value);
}

/** The two people in a seeded story: the person using the app, and another writer. */
export type SeedActor = "me" | "other";

export type SeedStep =
  | { actor: SeedActor; kind: "start"; opening: string }
  | { actor: SeedActor; kind: "join" }
  | { actor: SeedActor; kind: "write"; text: string; startsParagraph: boolean }
  | { actor: SeedActor; kind: "leave" };

/**
 * How many passages the `long` story gets after its opening. About 75 characters each, so the
 * text runs to well over a phone screen's height (800 points holds roughly 25 lines), and a
 * check of scrolling and of the bottom of the page has something to scroll.
 */
export const LONG_STORY_PASSAGES = 30;

/** Every fifth passage opens a new paragraph, so the long story is not one block of text. */
const PARAGRAPH_EVERY = 5;

const SENTENCES = [
  "The lantern swung low as the wind found the gap in the shutters.",
  "Nobody had told them the bridge was gone until they reached the water.",
  "She kept the map folded small, in case the others asked where it led.",
  "By noon the street had filled with people carrying the same grey umbrella.",
  "He counted the steps again, and again the total came out one short.",
];

function passage(index: number): string {
  return `${SENTENCES[index % SENTENCES.length] ?? ""} (${(index + 1).toString()})`;
}

/**
 * The steps that leave one story in `state`, as the person using the app ("me") sees it. The other
 * writer starts the story, so "me" joins as a second writer and takes the first turn:
 *
 * - `holder`: me holding the turn, nothing written yet.
 * - `not-holder`: me wrote once, so the other writer holds the turn.
 * - `long`: the two take turns until the story is long, ending on me.
 * - `left`: me joined and then left.
 */
export function seedPlan(state: SeedState): SeedStep[] {
  const start: SeedStep = {
    actor: "other",
    kind: "start",
    opening: "It began on the night the power went out across the whole valley.",
  };
  const join: SeedStep = { actor: "me", kind: "join" };

  if (state === "holder") {
    return [start, join];
  }
  if (state === "not-holder") {
    return [start, join, { actor: "me", kind: "write", text: passage(0), startsParagraph: false }];
  }
  if (state === "left") {
    return [start, join, { actor: "me", kind: "leave" }];
  }

  return [
    start,
    join,
    ...Array.from({ length: LONG_STORY_PASSAGES }, (_, index): SeedStep => ({
      // Me holds the turn after joining, so the writers alternate from me.
      actor: index % 2 === 0 ? "me" : "other",
      kind: "write",
      text: passage(index),
      startsParagraph: index % PARAGRAPH_EVERY === PARAGRAPH_EVERY - 1,
    })),
  ];
}

/**
 * Sends the plan's steps in order, each as its actor, and returns the story's ID. `names` are the
 * display names a writer gives with their first step, which their later steps use again.
 */
export async function runSeedPlan(
  plan: SeedStep[],
  writers: Record<SeedActor, StorySteps>,
  names: Record<SeedActor, string>,
): Promise<string> {
  const named = new Set<SeedActor>();
  const nameFor = (actor: SeedActor): string | undefined => {
    if (named.has(actor)) {
      return undefined;
    }
    named.add(actor);

    return names[actor];
  };

  const story: { id: string | null } = { id: null };
  // Each step waits for the one before it, so they are chained rather than awaited in a loop.
  await plan.reduce(async (previous, step) => {
    await previous;
    const steps = writers[step.actor];
    if (step.kind === "start") {
      story.id = await steps.start(step.opening, nameFor(step.actor));
    } else if (story.id === null) {
      throw new Error("The plan must start the story before anything else.");
    } else if (step.kind === "join") {
      await steps.join(story.id, nameFor(step.actor));
    } else if (step.kind === "write") {
      await steps.write(story.id, step.text, step.startsParagraph);
    } else {
      await steps.leave(story.id);
    }
  }, Promise.resolve());
  if (story.id === null) {
    throw new Error("The plan never started a story.");
  }

  return story.id;
}

/** What `pnpm dev:seed` prints: the two links that open the story as "me", and my device token. */
export function formatSeedOutput(args: {
  state: SeedState;
  storyId: string;
  proxyOrigin: string;
  deviceToken: string;
}): string {
  const { state, storyId, proxyOrigin, deviceToken } = args;

  return [
    `Seeded a story in the "${state}" state.`,
    `Web:          ${devWebLink(proxyOrigin, storyId, deviceToken)}`,
    `App:          ${devAppLink(storyId, deviceToken)}`,
    `Device token: ${deviceToken}`,
    "The web link opens as that writer only in a browser with no device token yet, such as a private window.",
  ].join("\n");
}
