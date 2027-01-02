import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deleteStoreAppPushToken,
  deleteStoreAppPushTokenByToken,
  loadStoreAppPushTokens,
  saveStoreAppPushToken,
} from "./storeAppPushTokenRepo";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { insertUser } from "../testing/users";

const appToken = (token: string, userId: string, createdAt: number) => ({
  token,
  userId,
  createdAt,
});

describe("storeAppPushTokenRepo", () => {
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
        "intruder",
        "any",
        "cap",
        "cap-other",
        "renewed",
        "hands-on",
        "handed-to",
      ].map((id) => insertUser(db, id)),
    );
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("loads a user's tokens, oldest first, and no one else's", async () => {
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[b]", "load", 2));
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[a]", "load", 1));
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[other]", "someone-else", 1));

    expect(await loadStoreAppPushTokens(db, "load")).toEqual([
      { token: "ExponentPushToken[a]" },
      { token: "ExponentPushToken[b]" },
    ]);
    expect(await loadStoreAppPushTokens(db, "nobody")).toEqual([]);
  });

  it("replaces the owner of a stored token and renews its created_at", async () => {
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[same]", "first", 1));
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[same]", "second", 99));

    expect(await loadStoreAppPushTokens(db, "first")).toEqual([]);
    expect(await loadStoreAppPushTokens(db, "second")).toEqual([
      { token: "ExponentPushToken[same]" },
    ]);
    const stored = await db
      .prepare("SELECT created_at FROM store_app_push_tokens WHERE token = ?")
      .bind("ExponentPushToken[same]")
      .all();
    expect(stored.results).toEqual([{ created_at: 99 }]);
  });

  it("deletes a token only for the user that owns it", async () => {
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[mine]", "owner", 1));

    await deleteStoreAppPushToken(db, "intruder", "ExponentPushToken[mine]");
    expect(await loadStoreAppPushTokens(db, "owner")).toHaveLength(1);

    await deleteStoreAppPushToken(db, "owner", "ExponentPushToken[mine]");
    expect(await loadStoreAppPushTokens(db, "owner")).toEqual([]);
  });

  it("deletes a gone token whoever owned it", async () => {
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[gone]", "any", 1));

    await deleteStoreAppPushTokenByToken(db, "ExponentPushToken[gone]");

    expect(await loadStoreAppPushTokens(db, "any")).toEqual([]);
  });

  it("keeps the saved token and the user's newest others", async () => {
    await saveStoreAppPushToken(db, appToken("ExponentPushToken[taken]", "cap-other", 1));
    for (const at of [2, 3, 4]) {
      await saveStoreAppPushToken(db, appToken(`ExponentPushToken[cap${String(at)}]`, "cap", at));
    }

    await saveStoreAppPushToken(db, appToken("ExponentPushToken[taken]", "cap", 9));

    expect((await loadStoreAppPushTokens(db, "cap")).map(({ token }) => token)).toEqual([
      "ExponentPushToken[cap3]",
      "ExponentPushToken[cap4]",
      "ExponentPushToken[taken]",
    ]);
  });

  // A phone saves its token again at each start, so one in use must outlast one that isn't.
  it("drops the token saved longest ago, not the one stored first", async () => {
    for (const [name, at] of [
      ["daily", 1],
      ["two", 2],
      ["three", 3],
      ["daily", 4],
      ["four", 5],
    ] as const) {
      await saveStoreAppPushToken(db, appToken(`ExponentPushToken[${name}]`, "renewed", at));
    }

    expect((await loadStoreAppPushTokens(db, "renewed")).map(({ token }) => token)).toEqual([
      "ExponentPushToken[three]",
      "ExponentPushToken[daily]",
      "ExponentPushToken[four]",
    ]);
  });

  it("keeps all story events through a save that doesn't say, until another user takes over", async () => {
    const token = "ExponentPushToken[events]";
    const storedFlag = async () =>
      (
        await db
          .prepare("SELECT all_story_events FROM store_app_push_tokens WHERE token = ?")
          .bind(token)
          .all()
      ).results;

    await saveStoreAppPushToken(db, { ...appToken(token, "hands-on", 1), allStoryEvents: true });
    await saveStoreAppPushToken(db, appToken(token, "hands-on", 2));
    expect(await storedFlag()).toEqual([{ all_story_events: 1 }]);

    await saveStoreAppPushToken(db, appToken(token, "handed-to", 3));
    expect(await storedFlag()).toEqual([{ all_story_events: 0 }]);
  });
});
