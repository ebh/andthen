import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deletePushSubscriptionByEndpoint,
  deletePushSubscription,
  loadPushSubscriptions,
  savePushSubscription,
} from "./pushRepo";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { insertUser } from "../testing/users";

const subscription = (endpoint: string, userId: string, createdAt: number) => ({
  endpoint,
  userId,
  p256dh: `key-${endpoint}`,
  auth: `auth-${endpoint}`,
  createdAt,
});

const row = (endpoint: string) => ({
  endpoint,
  p256dh: `key-${endpoint}`,
  auth: `auth-${endpoint}`,
});

describe("pushRepo", () => {
  let testEnv: TestEnv;
  let db: Env["DB"];

  beforeAll(async () => {
    testEnv = await createTestEnv();
    db = testEnv.env.DB;
    await Promise.all(
      [
        "load",
        "someone-else",
        "first",
        "second",
        "owner",
        "renewed",
        "intruder",
        "any",
        "cap",
        "cap-other",
        "flag",
        "hands-on",
        "handed-to",
      ].map((id) => insertUser(db, id)),
    );
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("loads a user's subscriptions, oldest first, and no one else's", async () => {
    await savePushSubscription(db, subscription("https://push.test/b", "load", 2));
    await savePushSubscription(db, subscription("https://push.test/a", "load", 1));
    await savePushSubscription(db, subscription("https://push.test/other", "someone-else", 1));

    expect(await loadPushSubscriptions(db, "load")).toEqual([
      row("https://push.test/a"),
      row("https://push.test/b"),
    ]);
    expect(await loadPushSubscriptions(db, "nobody")).toEqual([]);
  });

  it("replaces the keys and owner of a stored endpoint but renews its created_at", async () => {
    await savePushSubscription(db, subscription("https://push.test/same", "first", 1));
    await savePushSubscription(db, {
      ...subscription("https://push.test/same", "second", 99),
      p256dh: "new-key",
      auth: "new-auth",
    });

    expect(await loadPushSubscriptions(db, "first")).toEqual([]);
    expect(await loadPushSubscriptions(db, "second")).toEqual([
      { endpoint: "https://push.test/same", p256dh: "new-key", auth: "new-auth" },
    ]);
    const stored = await db
      .prepare("SELECT created_at FROM push_subscriptions WHERE endpoint = ?")
      .bind("https://push.test/same")
      .all();
    expect(stored.results).toEqual([{ created_at: 99 }]);
  });

  it("deletes a subscription only for the user that owns it", async () => {
    await savePushSubscription(db, subscription("https://push.test/mine", "owner", 1));

    await deletePushSubscription(db, "intruder", "https://push.test/mine");
    expect(await loadPushSubscriptions(db, "owner")).toHaveLength(1);

    await deletePushSubscription(db, "owner", "https://push.test/mine");
    expect(await loadPushSubscriptions(db, "owner")).toEqual([]);
  });

  it("deletes a gone subscription whoever owned it", async () => {
    await savePushSubscription(db, subscription("https://push.test/gone", "any", 1));

    await deletePushSubscriptionByEndpoint(db, "https://push.test/gone");

    expect(await loadPushSubscriptions(db, "any")).toEqual([]);
  });

  // Saving one more than a user is pushed to must drop the oldest, never the one just saved, even
  // when that one was first stored before all the others and belonged to somebody else.
  it("keeps the saved subscription and the user's newest others", async () => {
    await savePushSubscription(db, subscription("https://push.test/taken", "cap-other", 1));
    for (const at of [2, 3, 4]) {
      await savePushSubscription(db, subscription(`https://push.test/cap${String(at)}`, "cap", at));
    }

    await savePushSubscription(db, subscription("https://push.test/taken", "cap", 9));

    expect((await loadPushSubscriptions(db, "cap")).map(({ endpoint }) => endpoint)).toEqual([
      "https://push.test/cap3",
      "https://push.test/cap4",
      "https://push.test/taken",
    ]);
  });

  it.each([
    ["is off for a new subscription that doesn't say", [undefined], 0],
    ["is kept by a later save that doesn't say", [true, undefined], 1],
    ["is changed by a later save that says", [true, false], 0],
  ])("all story events %s", async (_name, saves, stored) => {
    const endpoint = `https://push.test/events-${String(saves)}`;
    for (const allStoryEvents of saves) {
      await savePushSubscription(db, { ...subscription(endpoint, "flag", 1), allStoryEvents });
    }

    expect(await storedFlag(endpoint)).toEqual([{ all_story_events: stored }]);
  });

  // A browser saves its subscription again at each load, so one in use must outlast one that isn't.
  it("drops the subscription saved longest ago, not the one stored first", async () => {
    for (const [name, at] of [
      ["daily", 1],
      ["two", 2],
      ["three", 3],
      ["daily", 4],
      ["four", 5],
    ] as const) {
      await savePushSubscription(db, subscription(`https://push.test/${name}`, "renewed", at));
    }

    expect((await loadPushSubscriptions(db, "renewed")).map(({ endpoint }) => endpoint)).toEqual([
      "https://push.test/three",
      "https://push.test/daily",
      "https://push.test/four",
    ]);
  });

  // The choice was the other user's, and a client that doesn't say never made one.
  it("turns all story events off when another user takes a subscription over without saying", async () => {
    const endpoint = "https://push.test/handed-on";
    const first = subscription(endpoint, "hands-on", 1);
    await savePushSubscription(db, { ...first, allStoryEvents: true });

    await savePushSubscription(db, subscription(endpoint, "handed-to", 2));

    expect(await storedFlag(endpoint)).toEqual([{ all_story_events: 0 }]);
  });

  async function storedFlag(endpoint: string) {
    const stored = await db
      .prepare("SELECT all_story_events FROM push_subscriptions WHERE endpoint = ?")
      .bind(endpoint)
      .all();

    return stored.results;
  }
});
