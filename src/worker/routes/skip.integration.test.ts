import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  readError,
  readStory,
  T0,
  type Browser,
  type Clock,
  nameInTest,
} from "../testing/browser";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { TURN_WINDOW_MS } from "../../shared/validation";
import { gateLoads } from "../testing/gatedDb";

describe("POST /api/stories/:storyId/skip", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);

  // Ana created the story and Ben joined: Ben holds the turn at version 1.
  async function twoPersonStory(): Promise<{ ana: Browser; ben: Browser; storyId: string }> {
    clock.now = T0;
    const [ana, ben] = [newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId);

    return { ana, ben, storyId };
  }

  // Ana wrote first, Ben holds from T0 at version 2, Cat is third in the turn order.
  async function threeAtT0() {
    clock.now = T0;
    const [ana, ben, cat] = [newBrowser(), newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId, nameInTest("Ben"));
    await joinStory(cat, storyId, nameInTest("Cat"));

    return { ana, ben, cat, storyId };
  }

  const turnRow = (storyId: string) =>
    testEnv.env.DB.prepare(
      "SELECT current_position AS p, turn_started_at AS t, turn_version AS v, last_contributor_position AS l FROM stories WHERE id = ?",
    )
      .bind(storyId)
      .first();

  describe("skipping", () => {
    it("answers 403 not_participant to a non-participant and 404 not_found for an unknown story", async () => {
      const { storyId } = await twoPersonStory();

      const stranger = await newBrowser().post(`/api/stories/${storyId}/skip`, { turnVersion: 1 });
      const unknown = await newBrowser().post("/api/stories/zzzzz/skip", { turnVersion: 1 });

      expect(stranger.status).toBe(403);
      expect(await readError(stranger)).toBe("not_participant");
      expect(unknown.status).toBe(404);
      expect(await readError(unknown)).toBe("not_found");
    });

    it("answers 403 cannot_skip_self to the holder", async () => {
      const { ben, storyId } = await twoPersonStory();

      const response = await ben.post(`/api/stories/${storyId}/skip`, { turnVersion: 1 });

      expect(response.status).toBe(403);
      expect(await readError(response)).toBe("cannot_skip_self");
    });

    it("answers 409 stale_turn for an old version", async () => {
      const { ana, storyId } = await twoPersonStory();

      const response = await ana.post(`/api/stories/${storyId}/skip`, { turnVersion: 0 });

      expect(response.status).toBe(409);
      expect(await readError(response)).toBe("stale_turn");
    });

    it("answers 409 no_one_to_skip_to when the skip would come straight back", async () => {
      const { ben, storyId } = await twoPersonStory();
      await ben.post(`/api/stories/${storyId}/passages`, {
        text: "Hi.",
        turnVersion: 1,
        startsParagraph: false,
      });
      // Ana holds at version 2, and Ben (the last writer) is the only other person.

      const response = await ben.post(`/api/stories/${storyId}/skip`, { turnVersion: 2 });

      expect(response.status).toBe(409);
      expect(await readError(response)).toBe("no_one_to_skip_to");
    });
  });

  it("lets a third person skip the holder, and the turn passes over the last writer", async () => {
    clock.now = T0;
    const [ana, ben, cat] = [newBrowser(), newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId, nameInTest("Ben"));
    await ben.post(`/api/stories/${storyId}/passages`, {
      text: "Ben's turn.",
      turnVersion: 1,
      startsParagraph: false,
    });
    const catId = await joinStory(cat, storyId, nameInTest("Cat"));
    expect((await readStory(cat, storyId)).turn.version).toBe(3);

    clock.now = T0 + 5000;
    const skipped = await cat.post(`/api/stories/${storyId}/skip`, { turnVersion: 3 });

    expect(skipped.status).toBe(204);
    const view = await readStory(cat, storyId);
    expect(view.turn).toEqual({
      holderId: catId,
      holderIsWriting: false,
      endsAt: T0 + 5000 + TURN_WINDOW_MS,
      version: 4,
    });
  });

  it("saves a skip over two expired windows, from the version it loaded", async () => {
    const { cat, storyId } = await threeAtT0();

    clock.now = T0 + 2 * TURN_WINDOW_MS + 5;
    // Two windows passed: Ben holds again at version 4. Cat skips him and takes the turn.
    const response = await cat.post(`/api/stories/${storyId}/skip`, { turnVersion: 4 });

    expect(response.status).toBe(204);
    expect(await turnRow(storyId)).toEqual({ p: 2, t: clock.now, v: 5, l: 0 });
  });
});

interface Story {
  storyId: string;
  as: (name: string) => Browser;
}

async function raced(
  requests: (() => Promise<Response>)[],
): Promise<{ statuses: number[]; errors: string[] }> {
  const responses = await Promise.all(requests.map((request) => request()));
  const failures = responses.filter(
    (response) => response.status !== 204 && response.status !== 201,
  );

  return {
    statuses: responses.map((response) => response.status).toSorted((a, b) => a - b),
    errors: await Promise.all(failures.map(readError)),
  };
}

// Every race below holds all requests at the story load until each has loaded, so they all
// write against the same stored version. Exactly one write may win; the rest get 409 stale_turn.
describe("concurrent writes to one story", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);

  // Ana creates the story, then each name joins in order.
  async function storyWith(names: string[]): Promise<Story> {
    clock.now = T0;
    const ana = newBrowser();
    const storyId = await createStory(ana);
    const browsers = new Map<string, Browser>([[nameInTest("Ana"), ana]]);
    for (const name of names) {
      const browser = newBrowser();
      await joinStory(browser, storyId, name);
      browsers.set(name, browser);
    }

    return {
      storyId,
      as: (name) => {
        const browser = browsers.get(name);
        if (browser === undefined) {
          throw new Error(`${name} is not in the story`);
        }

        return browser;
      },
    };
  }

  const gated = (requests: number) => ({ env: { DB: gateLoads(testEnv.env.DB, requests) } });

  it("lets one of two skips by different people win", async () => {
    const { as, storyId } = await storyWith([
      nameInTest("Ben"),
      nameInTest("Cat"),
      nameInTest("Dee"),
    ]);
    const [ana, cat] = [as(nameInTest("Ana")), as(nameInTest("Cat"))];
    const gate = gated(2);

    const { statuses, errors } = await raced([
      () => ana.post(`/api/stories/${storyId}/skip`, { turnVersion: 3 }, gate),
      () => cat.post(`/api/stories/${storyId}/skip`, { turnVersion: 3 }, gate),
    ]);

    expect(statuses).toEqual([204, 409]);
    expect(errors).toEqual(["stale_turn"]);
    expect((await readStory(ana, storyId)).turn.version).toBe(4);
  });
});
