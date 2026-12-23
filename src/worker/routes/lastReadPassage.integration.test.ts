import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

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
} from "../testing/browser";
import { createFakePushSender } from "../testing/fakePushSender";
import { createTestEnv, type TestEnv } from "../testing/testEnv";

const sentViewSchema = z.object({
  lastReadPassageId: z.string().nullable(),
  participants: z.array(z.record(z.string(), z.unknown())),
});

describe("PUT /api/stories/:storyId/last-read-passage", () => {
  let testEnv: TestEnv;
  let env: Env;
  let notified = 0;
  const clock: Clock = { now: T0 };
  const sender = createFakePushSender();
  const app = createTestApp(clock, undefined, undefined, undefined, sender);

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = withCountingRoom(testEnv.env, () => {
      notified += 1;
    });
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, env);

  // Ana wrote the opening, then Ben and Ana wrote one each, so there are three passages.
  async function storyOfThree() {
    const [ana, ben] = [newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId);
    await write(ben, storyId);
    await write(ana, storyId);
    const [first = "", second = "", third = ""] = (await readStory(ana, storyId)).passages.map(
      ({ id }) => id,
    );

    return { ana, ben, storyId, first, second, third };
  }

  const turnRow = (storyId: string) =>
    testEnv.env.DB.prepare("SELECT * FROM stories WHERE id = ?").bind(storyId).first();

  it("saves the caller's place for them alone, without touching the turn or telling anyone", async () => {
    const { ana, ben, storyId, second } = await storyOfThree();
    await Promise.all([...ana.backgroundWork, ...ben.backgroundWork]);
    const before = await turnRow(storyId);
    const [notifiedBefore, pushedBefore] = [notified, sender.sent.length];
    const background = ana.backgroundWork.length;

    expect(await lastRead(ana, storyId)).toBeNull();
    const response = await save(ana, storyId, second);

    expect(response.status).toBe(204);
    expect(await lastRead(ana, storyId)).toBe(second);
    expect(await turnRow(storyId)).toEqual(before);
    expect(ana.backgroundWork).toHaveLength(background);
    expect([notified, sender.sent.length]).toEqual([notifiedBefore, pushedBefore]);
    // The body is read unparsed, because the schema would drop a field that leaked.
    const asBen = sentViewSchema.parse(await (await ben.get(`/api/stories/${storyId}`)).json());
    expect(asBen.lastReadPassageId).toBeNull();
    expect(asBen.participants.map((participant) => Object.keys(participant))).toEqual([
      ["id", "userId", "displayName"],
      ["id", "userId", "displayName"],
    ]);
  });

  it("only moves forward, whichever order the saves arrive in", async () => {
    const { ana, storyId, first, second, third } = await storyOfThree();

    const responses = await Promise.all([save(ana, storyId, third), save(ana, storyId, second)]);
    const late = await save(ana, storyId, first);
    const afterLate = await lastRead(ana, storyId);
    const repeat = await save(ana, storyId, third);

    expect([...responses, late, repeat].map(({ status }) => status)).toEqual([204, 204, 204, 204]);
    expect([afterLate, await lastRead(ana, storyId)]).toEqual([third, third]);
  });

  it("answers 404 not_found for a passage of another story, and saves nothing", async () => {
    const { ana, storyId } = await storyOfThree();
    const { third: elsewhere } = await storyOfThree();

    const response = await save(ana, storyId, elsewhere);

    expect(response.status).toBe(404);
    expect(await readError(response)).toBe("not_found");
    expect(await lastRead(ana, storyId)).toBeNull();
  });

  it("answers 403 not_participant to a non-participant", async () => {
    const { storyId, first } = await storyOfThree();

    const response = await save(newBrowser(), storyId, first);

    expect(response.status).toBe(403);
    expect(await readError(response)).toBe("not_participant");
  });

  it("answers 400 bad_request for a body with no passage ID", async () => {
    const { ana, storyId } = await storyOfThree();

    const response = await save(ana, storyId, 2);

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("bad_request");
  });

  it("forgets the place when the caller leaves, and refuses a save until they rejoin", async () => {
    const { ben, storyId, third } = await storyOfThree();
    await save(ben, storyId, third);

    await ben.post(`/api/stories/${storyId}/leave`, {});
    const whileAway = await save(ben, storyId, third);
    const stored = await testEnv.env.DB.prepare(
      `SELECT COUNT(*) AS saved FROM participants
       WHERE story_id = ? AND last_read_passage_id IS NOT NULL`,
    )
      .bind(storyId)
      .first();
    await ben.post(`/api/stories/${storyId}/rejoin`, {});

    expect(whileAway.status).toBe(403);
    expect(await readError(whileAway)).toBe("left_story");
    expect(z.object({ saved: z.number() }).parse(stored).saved).toBe(0);
    expect(await lastRead(ben, storyId)).toBeNull();
  });
});

const save = (browser: Browser, storyId: string, passageId: unknown) =>
  browser.put(`/api/stories/${storyId}/last-read-passage`, { passageId });

const lastRead = async (browser: Browser, storyId: string) =>
  (await readStory(browser, storyId)).lastReadPassageId;

async function write(browser: Browser, storyId: string): Promise<void> {
  const { turn } = await readStory(browser, storyId);
  const response = await browser.post(`/api/stories/${storyId}/passages`, {
    text: "And then.",
    turnVersion: turn.version,
    startsParagraph: false,
  });
  expect(response.status).toBe(201);
}

// The test bed's STORY_ROOM can't reach the Durable Object, so this one counts what it is told.
function withCountingRoom(base: Env, told: () => void): Env {
  const notify = () => {
    told();
    return Promise.resolve();
  };

  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, {
    STORY_ROOM: { getByName: () => ({ notify }) },
  });
}
