import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createPhone,
  createTestApp,
  nameInTest,
  T0,
  type Browser,
} from "../../src/worker/testing/browser.ts";
import { createTestEnv, type TestEnv } from "../../src/worker/testing/testEnv.ts";
import { LONG_STORY_PASSAGES, runSeedPlan, seedPlan, type SeedState } from "./seedPlan.ts";

// The plans run over the same story steps `pnpm dev:seed` sends, here against a real test Worker
// with an in-memory database. Without it, a plan could pass its unit tests and still leave the
// story in another state than its name says.
describe("seed plans against a Worker", () => {
  let testEnv: TestEnv;
  let env: Env;
  const app = createTestApp({ now: T0 });

  beforeAll(async () => {
    testEnv = await createTestEnv();
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- the live room is not under test
    env = Object.assign(Object.create(null), testEnv.env, {
      STORY_ROOM: {
        getByName: () => ({
          fetch: () => Promise.resolve(new Response("room")),
          notify: () => Promise.resolve(),
        }),
      },
    });
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  async function seed(state: SeedState): Promise<{ me: Browser; storyId: string }> {
    const me = createPhone(app, env);
    const other = createPhone(app, env);
    const storyId = await runSeedPlan(
      seedPlan(state),
      { me: me.steps, other: other.steps },
      { me: nameInTest("Me"), other: nameInTest("Other") },
    );

    return { me, storyId };
  }

  it("holder leaves me holding the turn with the opening written", async () => {
    const { me, storyId } = await seed("holder");

    const view = await me.steps.read(storyId);

    expect(view.turn.holderId).toBe(view.me);
    expect(view.passages).toHaveLength(1);
  });

  it("not-holder leaves the other writer holding the turn", async () => {
    const { me, storyId } = await seed("not-holder");

    const view = await me.steps.read(storyId);

    expect(view.turn.holderId).not.toBeNull();
    expect(view.turn.holderId).not.toBe(view.me);
    expect(view.passages).toHaveLength(2);
  });

  // About 90 requests through the test Worker: half a second on a quiet machine, past the
  // default 5 seconds while dev servers and simulators share it.
  it("long leaves the opening and every passage, and my turn", async () => {
    const { me, storyId } = await seed("long");

    const view = await me.steps.read(storyId);

    expect(view.passages).toHaveLength(LONG_STORY_PASSAGES + 1);
    expect(view.turn.holderId).toBe(view.me);
  }, 30_000);

  it("left refuses me the story as one I left", async () => {
    const { me, storyId } = await seed("left");

    await expect(me.steps.read(storyId)).rejects.toThrow(/403.*left_story/);
  });
});
