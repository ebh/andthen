import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EMPTY_RESERVATION_MS, RESERVED_TURN_MS, TURN_WINDOW_MS } from "../../shared/validation";
import type { Db } from "../db/storyRepo";
import { bringsAlarmForward, passTimedOutTurn } from "./turnTimeout";
import {
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  readStory,
  T0,
  type Browser,
  type Clock,
  nameInTest,
} from "../testing/browser";
import { putStoreAppPushToken } from "../testing/storeAppPushTokens";
import { putPushSubscription } from "../testing/pushSubscriptions";
import { createFakePushSender, type FakePushSender } from "../testing/fakePushSender";
import { reserveTurn, sendWriting } from "../testing/reservations";
import { createTestEnv, type TestEnv } from "../testing/testEnv";

const OPENING = "Once upon a time, in a village by the sea, a lantern went out.";
const ORIGIN = "https://app.example.test";
const P256DH = "B".repeat(87);
const AUTH = "a".repeat(22);
const LAPSED = T0 + TURN_WINDOW_MS + 1000;

describe("bringsAlarmForward", () => {
  it.each([
    ["no alarm is set", null, 50, true],
    ["the time is sooner than the alarm", 60, 50, true],
    ["the time is later than the alarm", 40, 50, false],
    ["the time is the alarm's", 50, 50, false],
    ["there is no time and an alarm is set", 40, null, false],
    ["there is neither", null, null, false],
  ])("when %s", (_case, alarm, deadline, expected) => {
    expect(bringsAlarmForward(alarm, deadline)).toBe(expected);
  });
});

describe("passTimedOutTurn", () => {
  let testEnv: TestEnv;
  let storyCount = 0;

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  function newApp() {
    const clock: Clock = { now: T0 };
    storyCount += 1;

    return createTestApp(clock, () => `t${String(storyCount).padStart(4, "0")}`);
  }

  // Ana (0) wrote the opening, Ben (1) holds the turn from T0, Cy (2) is next.
  async function story() {
    const app = newApp();
    const env = quietRoom(testEnv.env);
    const ana = createBrowser(app, env);
    const ben = createBrowser(app, env);
    const cy = createBrowser(app, env);
    const storyId = await createStory(ana, nameInTest("Ana"), OPENING);
    await joinStory(ben, storyId, nameInTest("Ben"));
    await joinStory(cy, storyId, nameInTest("Cy"));

    return { ben, cy, storyId, sender: createFakePushSender() };
  }

  // Ana wrote the opening, Dan reserved the turn at T0 and Ben waits behind him.
  async function reservedStory() {
    const app = newApp();
    const env = quietRoom(testEnv.env);
    const [ana, ben, dan] = [
      createBrowser(app, env),
      createBrowser(app, env),
      createBrowser(app, env),
    ];
    const storyId = await createStory(ana, nameInTest("Ana"), OPENING);
    await reserveTurn(dan, storyId);
    await joinStory(ben, storyId, nameInTest("Ben"));
    const endpoint = await subscribe(ben, `ben-${storyId}`);

    return { ben, dan, endpoint, storyId, sender: createFakePushSender() };
  }

  function fire(storyId: string, sender: FakePushSender, now: number, db: Db = testEnv.env.DB) {
    return passTimedOutTurn(db, () => sender, { storyId, origin: ORIGIN, now });
  }

  it("saves the turn the expiry produced and pushes the writer it landed on", async () => {
    const { cy, storyId, sender } = await story();
    const endpoint = await subscribe(cy, "cy");
    const before = (await readStory(cy, storyId)).turn;

    const outcome = await fire(storyId, sender, LAPSED);

    const after = await readStory(cy, storyId);
    expect(outcome).toEqual({
      saved: true,
      turn: { version: before.version + 1, deadline: T0 + 2 * TURN_WINDOW_MS },
    });
    expect(after.turn.holderId).toBe(after.me);
    expect(after.turn.version).toBe(before.version + 1);
    expect(sender.sent.map(({ subscription }) => subscription.endpoint)).toEqual([endpoint]);
    expect(sender.sent[0]?.message.data.notification.navigate).toBe(`${ORIGIN}/${storyId}`);
    expect(sender.sent[0]?.message.ttlSeconds).toBe((T0 + 2 * TURN_WINDOW_MS - LAPSED) / 1000);
  });

  it("pushes the installed app of the writer the expiry landed on", async () => {
    const { cy, storyId, sender } = await story();
    const token = "ExponentPushToken[timeout-cy]";
    expect((await putStoreAppPushToken(cy, { token })).status).toBe(204);

    await fire(storyId, sender, LAPSED);

    expect(sender.sent).toEqual([]);
    expect(sender.sentToStoreApps.map((sent) => sent.appToken.token)).toEqual([token]);
    expect(sender.sentToStoreApps[0]?.message.ttlSeconds).toBe(
      (T0 + 2 * TURN_WINDOW_MS - LAPSED) / 1000,
    );
  });

  it("does nothing the second time it fires", async () => {
    const { cy, storyId, sender } = await story();
    await subscribe(cy, "cy-again");
    await fire(storyId, sender, LAPSED);
    sender.sent.length = 0;

    const outcome = await fire(storyId, sender, LAPSED + 1000);

    expect(outcome).toEqual({
      saved: false,
      turn: { version: 3, deadline: T0 + 2 * TURN_WINDOW_MS },
    });
    expect(sender.sent).toEqual([]);
  });

  it("writes and pushes nothing before the deadline, and returns the real deadline", async () => {
    const { cy, storyId, sender } = await story();
    await subscribe(cy, "cy-early");
    const before = (await readStory(cy, storyId)).turn.version;

    const outcome = await fire(storyId, sender, T0 + TURN_WINDOW_MS - 1);

    expect(outcome).toEqual({
      saved: false,
      turn: { version: before, deadline: T0 + TURN_WINDOW_MS },
    });
    expect((await readStory(cy, storyId)).turn.version).toBe(before);
    expect(sender.sent).toEqual([]);
  });

  it("does nothing for a story that waits, and for an unknown story", async () => {
    const solo = createBrowser(newApp(), quietRoom(testEnv.env));
    const storyId = await createStory(solo, nameInTest("Ana"), OPENING);
    const sender = createFakePushSender();

    expect(await fire(storyId, sender, LAPSED)).toEqual({
      saved: false,
      turn: { version: 0, deadline: null },
    });
    expect(await fire("nosuchstory", sender, LAPSED)).toEqual({ saved: false, turn: null });
    expect((await readStory(solo, storyId)).turn.holderId).toBeNull();
    expect(sender.sent).toEqual([]);
  });

  it("writes and pushes nothing when a write wins the version guard, and returns its deadline", async () => {
    const { ben, cy, storyId, sender } = await story();
    await subscribe(cy, "cy-race");
    let loads = 0;
    const racing: Db = {
      prepare: (query) => testEnv.env.DB.prepare(query),
      batch: async <T>(statements: D1PreparedStatement[]) => {
        const results = await testEnv.env.DB.batch<T>(statements);
        loads += 1;
        if (loads === 1) {
          const version = (await readStory(ben, storyId)).turn.version;
          const written = await ben.post(`/api/stories/${storyId}/passages`, {
            text: "Just in time.",
            turnVersion: version,
            startsParagraph: false,
          });
          if (written.status !== 201) {
            throw new Error(`Competing write answered ${String(written.status)}`);
          }
        }

        return results;
      },
    };

    const outcome = await fire(storyId, sender, LAPSED, racing);

    // Ben's contribution handed the turn to Cy at T0, a fresh window from then.
    expect(outcome).toEqual({
      saved: false,
      turn: { version: 3, deadline: T0 + TURN_WINDOW_MS },
    });
    expect(sender.sent).toEqual([]);
  });

  it("saves the turn without pushing when the new holder has no subscription", async () => {
    const { storyId, sender } = await story();

    const outcome = await fire(storyId, sender, LAPSED);

    expect(outcome.saved).toBe(true);
    expect(sender.sent).toEqual([]);
  });

  it("sends no push when several lapsed windows bring the turn back to its holder", async () => {
    const { ben, storyId, sender } = await story();
    await subscribe(ben, "ben-many");
    const before = (await readStory(ben, storyId)).turn.version;

    // Ben, then Cy (Ana wrote last, so is passed over), then Ben again.
    const outcome = await fire(storyId, sender, T0 + 2 * TURN_WINDOW_MS + 1000);

    expect(outcome).toEqual({
      saved: true,
      turn: { version: before + 2, deadline: T0 + 3 * TURN_WINDOW_MS },
    });
    expect(sender.sent).toEqual([]);
  });

  it("sends no app push when several lapsed windows bring the turn back to its holder", async () => {
    const { ben, storyId, sender } = await story();
    expect(
      (await putStoreAppPushToken(ben, { token: "ExponentPushToken[timeout-ben]" })).status,
    ).toBe(204);

    await fire(storyId, sender, T0 + 2 * TURN_WINDOW_MS + 1000);

    expect(sender.sentToStoreApps).toEqual([]);
  });

  describe("with a reserved turn", () => {
    it("starts the next writer's turn when the ten minutes end, once", async () => {
      const { endpoint, storyId, sender } = await reservedStory();
      const until = T0 + RESERVED_TURN_MS;
      const turn = { version: 3, deadline: until + TURN_WINDOW_MS };

      expect(await fire(storyId, sender, until - 1)).toEqual({
        saved: false,
        turn: { version: 2, deadline: until },
      });
      expect(await fire(storyId, sender, until)).toEqual({ saved: true, turn });
      expect(await fire(storyId, sender, until)).toEqual({ saved: false, turn });
      expect(sender.sent.map(({ subscription }) => subscription.endpoint)).toEqual([endpoint]);
    });

    it("starts it sooner when the text box stays empty, once", async () => {
      const { dan, endpoint, storyId, sender } = await reservedStory();
      await sendWriting(dan, storyId, false);
      const emptied = T0 + EMPTY_RESERVATION_MS;
      const turn = { version: 4, deadline: emptied + TURN_WINDOW_MS };

      expect(await fire(storyId, sender, emptied - 1)).toEqual({
        saved: false,
        turn: { version: 3, deadline: emptied },
      });
      expect(await fire(storyId, sender, emptied)).toEqual({ saved: true, turn });
      expect(await fire(storyId, sender, emptied)).toEqual({ saved: false, turn });
      expect(sender.sent.map(({ subscription }) => subscription.endpoint)).toEqual([endpoint]);
    });

    it("ends the reservation with the next writer's turn, when neither of them writes", async () => {
      const { ben, dan, storyId, sender } = await reservedStory();
      await fire(storyId, sender, T0 + RESERVED_TURN_MS);

      const end = T0 + RESERVED_TURN_MS + TURN_WINDOW_MS;
      expect((await fire(storyId, sender, end)).saved).toBe(true);

      expect((await readStory(ben, storyId)).turn.reservedTurn).toBeUndefined();
      expect((await sendWriting(dan, storyId)).status).not.toBe(204);
    });
  });
});

async function subscribe(browser: Browser, name: string): Promise<string> {
  const endpoint = `https://fcm.googleapis.com/send/${name}`;
  const response = await putPushSubscription(browser, {
    endpoint,
    keys: { p256dh: P256DH, auth: AUTH },
  });
  expect(response.status).toBe(204);

  return endpoint;
}

function quietRoom(base: Env): Env {
  const room = { getByName: () => ({ notify: () => Promise.resolve() }) };

  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, { STORY_ROOM: room });
}
