import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { MAX_BROWSER_PUSHES_PER_REQUEST } from "../config";
import { createFakePushSender } from "../testing/fakePushSender";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { insertUser } from "../testing/users";
import type { PushMessage, PushSender } from "./push";
import { sendPushes, type Push } from "./sendPushes";

const message: PushMessage = {
  storyId: "abc12",
  data: {
    web_push: 8030,
    notification: { title: "t", body: "b", navigate: "https://x.test/abc12", tag: "turn-abc12" },
  },
  topic: "turn-abc12",
  ttlSeconds: 60,
};

const push = (userId: string, turnsAway: number): Push => ({
  userId,
  turnsAway,
  allStoryEventsOnly: false,
  message,
});

const endpoints = (sender: ReturnType<typeof createFakePushSender>) =>
  sender.sent.map(({ subscription }) => subscription.endpoint);

describe("sendPushes", () => {
  let testEnv: TestEnv;
  let db: Env["DB"];

  beforeAll(async () => {
    testEnv = await createTestEnv();
    db = testEnv.env.DB;
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  // Written as rows, because a save would trim them: a merge can leave a user with more.
  async function insertDevices(userId: string, count: number): Promise<void> {
    await insertUser(db, userId);
    await db.batch(
      Array.from({ length: count }, (_, age) => age + 1).flatMap((createdAt) => [
        db
          .prepare(
            `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
             VALUES (?, ?, 'k', 'a', ?)`,
          )
          .bind(`${userId}-web${String(createdAt)}`, userId, createdAt),
        db
          .prepare(
            "INSERT INTO store_app_push_tokens (token, user_id, created_at) VALUES (?, ?, ?)",
          )
          .bind(`${userId}-app${String(createdAt)}`, userId, createdAt),
      ]),
    );
  }

  it("sends to each user's three newest browsers and apps", async () => {
    await insertDevices("many", 4);
    const sender = createFakePushSender();

    await sendPushes(db, () => sender, [push("many", 0)]);

    expect(endpoints(sender)).toEqual(["many-web4", "many-web3", "many-web2"]);
    expect(sender.sentToStoreApps.map(({ appToken }) => appToken.token)).toEqual([
      "many-app4",
      "many-app3",
      "many-app2",
    ]);
  });

  // A story holds 50 writers, and a Free plan request makes 50 external calls.
  it("stops at the limit on browsers, soonest writers first, and reaches every app", async () => {
    const writers = Array.from({ length: 50 }, (_, turnsAway) => `w${String(turnsAway)}`);
    for (const userId of writers) {
      await insertDevices(userId, 1);
    }
    const sender = createFakePushSender();

    // Given furthest first, so the order sent is not the order given.
    await sendPushes(
      db,
      () => sender,
      writers.map((userId, turnsAway) => push(userId, turnsAway)).toReversed(),
    );

    expect(endpoints(sender)).toEqual(
      writers.slice(0, MAX_BROWSER_PUSHES_PER_REQUEST).map((userId) => `${userId}-web1`),
    );
    expect(sender.sentToStoreApps).toHaveLength(50);
  });

  it("gives users who write equally soon one browser each before anyone's second", async () => {
    await insertDevices("left", 2);
    await insertDevices("right", 2);
    const sender = createFakePushSender();

    await sendPushes(db, () => sender, [push("left", 0), push("right", 0)]);

    expect(endpoints(sender)).toEqual(["left-web2", "right-web2", "left-web1", "right-web1"]);
  });

  it("sends a push for all story events only to the devices that asked for them", async () => {
    await insertDevices("chooser", 2);
    await db.batch([
      db.prepare(
        "UPDATE push_subscriptions SET all_story_events = 1 WHERE endpoint = 'chooser-web1'",
      ),
      db.prepare(
        "UPDATE store_app_push_tokens SET all_story_events = 1 WHERE token = 'chooser-app2'",
      ),
    ]);
    const sender = createFakePushSender();

    await sendPushes(db, () => sender, [{ ...push("chooser", 1), allStoryEventsOnly: true }]);

    expect(endpoints(sender)).toEqual(["chooser-web1"]);
    expect(sender.sentToStoreApps.map(({ appToken }) => appToken.token)).toEqual(["chooser-app2"]);
  });

  // A request that runs out of CPU while encrypting the others must already have sent these.
  it("starts no other writer's browser until the holder's and the apps' have answered", async () => {
    await insertDevices("first", 1);
    await insertDevices("later", 1);
    const sender = createFakePushSender();
    const held = Promise.withResolvers<null>();
    const send = vi.fn<PushSender["send"]>(async (subscription, sent) => {
      await held.promise;
      return sender.send(subscription, sent);
    });

    const sending = sendPushes(db, () => ({ ...sender, send }), [
      push("later", 1),
      push("first", 0),
    ]);
    await vi.waitFor(() => {
      expect(sender.sentToStoreApps).toHaveLength(2);
    });
    expect(send).toHaveBeenCalledTimes(1);
    held.resolve(null);
    await sending;

    expect(endpoints(sender)).toEqual(["first-web1", "later-web1"]);
  });

  it("builds no sender when no one has a device", async () => {
    const buildSender = vi.fn<() => PushSender>();

    await sendPushes(db, buildSender, [push("nobody", 0)]);

    expect(buildSender).not.toHaveBeenCalled();
  });
});
