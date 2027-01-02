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
  accepting,
  COPYRIGHT_TERMS_VERSION,
  REFUSED_WORD,
} from "../testing/browser";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { TURN_WINDOW_MS } from "../../shared/validation";
import { gateLoads } from "../testing/gatedDb";

describe("POST /api/stories/:storyId/passages", () => {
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

  describe("contributing", () => {
    it("answers 403 not_participant to a non-participant", async () => {
      const { storyId } = await twoPersonStory();

      const response = await newBrowser().post(`/api/stories/${storyId}/passages`, {
        text: "Hi.",
        turnVersion: 1,
        startsParagraph: false,
      });

      expect(response.status).toBe(403);
      expect(await readError(response)).toBe("not_participant");
    });

    it("answers 403 not_your_turn to a participant who isn't the holder", async () => {
      const { ana, storyId } = await twoPersonStory();

      const response = await ana.post(`/api/stories/${storyId}/passages`, {
        text: "Hi.",
        turnVersion: 1,
        startsParagraph: false,
      });

      expect(response.status).toBe(403);
      expect(await readError(response)).toBe("not_your_turn");
    });

    it("answers 409 stale_turn for an old version and writes nothing", async () => {
      const { ben, storyId } = await twoPersonStory();

      const response = await ben.post(`/api/stories/${storyId}/passages`, {
        text: "Hi.",
        turnVersion: 0,
        startsParagraph: false,
      });

      expect(response.status).toBe(409);
      expect(await readError(response)).toBe("stale_turn");
      expect((await readStory(ben, storyId)).passages).toHaveLength(1);
    });

    it("answers 400 invalid_passage for a blank passage", async () => {
      const { ben, storyId } = await twoPersonStory();

      const response = await ben.post(`/api/stories/${storyId}/passages`, {
        text: "  ",
        turnVersion: 1,
        startsParagraph: false,
      });

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("invalid_passage");
    });

    it("answers 400 text_not_allowed for a passage the content filter refuses, and writes nothing", async () => {
      const { ben, storyId } = await twoPersonStory();
      const send = (text: string) =>
        ben.post(`/api/stories/${storyId}/passages`, {
          text,
          turnVersion: 1,
          startsParagraph: false,
        });

      const response = await send(`A ${REFUSED_WORD}.`);
      // The length is checked first, so a text that is also too long says that.
      const tooLong = await send(`${REFUSED_WORD} `.repeat(100));

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "text_not_allowed",
        field: "passage",
        words: `${REFUSED_WORD}.`,
      });
      expect(await readError(tooLong)).toBe("invalid_passage");
      const view = await readStory(ben, storyId);
      expect(view.passages).toHaveLength(1);
      expect(view.turn.version).toBe(1);
    });

    it("answers 404 for an unknown story", async () => {
      const response = await newBrowser().post("/api/stories/zzzzz/passages", {
        text: "Hi.",
        turnVersion: 0,
        startsParagraph: false,
      });

      expect(response.status).toBe(404);
    });
  });

  it("saves the resolved expiry when the new holder writes", async () => {
    clock.now = T0;
    const [ana, ben, cat] = [newBrowser(), newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId, nameInTest("Ben"));
    await joinStory(cat, storyId, nameInTest("Cat"));

    clock.now = T0 + TURN_WINDOW_MS + 5;
    const stale = await ben.post(`/api/stories/${storyId}/passages`, {
      text: "Too late.",
      turnVersion: 2,
      startsParagraph: false,
    });
    const late = await cat.post(`/api/stories/${storyId}/passages`, {
      text: "Cat takes over.",
      turnVersion: 3,
      startsParagraph: false,
    });

    expect(stale.status).toBe(409);
    expect(await readError(stale)).toBe("stale_turn");
    expect(late.status).toBe(201);
    const row = await testEnv.env.DB.prepare(
      "SELECT current_position AS p, turn_started_at AS t, turn_version AS v, last_contributor_position AS l FROM stories WHERE id = ?",
    )
      .bind(storyId)
      .first();
    // Cat (position 2) wrote at version 3; Ana (0) is next, not Ben (1, skipped by expiry)
    expect(row).toEqual({ p: 0, t: T0 + TURN_WINDOW_MS + 5, v: 4, l: 2 });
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

  it("lets one of several identical passages win", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben")]);
    const ben = as(nameInTest("Ben"));
    const gate = gated(4);
    const send = () =>
      ben.post(
        `/api/stories/${storyId}/passages`,
        { text: "Mine.", turnVersion: 1, startsParagraph: false },
        gate,
      );

    const { statuses, errors } = await raced([send, send, send, send]);

    expect(statuses).toEqual([201, 409, 409, 409]);
    expect(errors).toEqual(["stale_turn", "stale_turn", "stale_turn"]);
    expect((await readStory(ben, storyId)).passages).toHaveLength(2);
  });

  it("lets one of a contribution and a skip win", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben"), nameInTest("Cat")]);
    const [ben, cat] = [as(nameInTest("Ben")), as(nameInTest("Cat"))];
    const gate = gated(2);

    const { statuses, errors } = await raced([
      () =>
        ben.post(
          `/api/stories/${storyId}/passages`,
          { text: "Ben.", turnVersion: 2, startsParagraph: false },
          gate,
        ),
      () => cat.post(`/api/stories/${storyId}/skip`, { turnVersion: 2 }, gate),
    ]);

    // The contribution wins with 201 and the skip with 204; the other one loses with 409.
    expect(statuses.filter((status) => status === 409)).toHaveLength(1);
    expect(statuses.filter((status) => status === 201 || status === 204)).toHaveLength(1);
    expect(errors).toEqual(["stale_turn"]);
    const view = await readStory(cat, storyId);
    expect(view.turn.version).toBe(3);
    expect(view.passages.length).toBeLessThanOrEqual(2);
  });

  it("lets one of a contribution and the holder leaving win", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben"), nameInTest("Cat")]);
    const [ben, cat] = [as(nameInTest("Ben")), as(nameInTest("Cat"))];
    const gate = gated(2);

    const { statuses, errors } = await raced([
      () =>
        ben.post(
          `/api/stories/${storyId}/passages`,
          { text: "Ben.", turnVersion: 2, startsParagraph: false },
          gate,
        ),
      () => ben.post(`/api/stories/${storyId}/leave`, {}, gate),
    ]);

    // The contribution wins with 201 and the leave with 204; the other one loses with 409.
    expect(statuses.filter((status) => status === 409)).toHaveLength(1);
    expect(statuses.filter((status) => status === 201 || status === 204)).toHaveLength(1);
    expect(errors).toEqual(["stale_turn"]);
    expect((await readStory(cat, storyId)).turn.version).toBe(3);
  });

  it("fails a contribution that raced a join, because the join changes the turn order", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben")]);
    const ben = as(nameInTest("Ben"));
    const cat = await accepting(newBrowser());
    const gate = gated(2);

    const { statuses } = await raced([
      () =>
        ben.post(
          `/api/stories/${storyId}/passages`,
          { text: "Ben.", turnVersion: 1, startsParagraph: false },
          gate,
        ),
      () =>
        cat.post(
          `/api/stories/${storyId}/participants`,
          { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: nameInTest("Cat") },
          gate,
        ),
    ]);

    // Either the join won (three participants) or the contribution did (two passages).
    expect(statuses.filter((status) => status === 409)).toHaveLength(1);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    const view = await readStory(ben, storyId);
    expect(view.turn.version).toBe(2);
    expect(view.participants.length + view.passages.length).toBe(4);
  });
});
