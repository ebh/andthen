import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deleteStoreAppPushToken,
  deleteStoreAppPushTokenByToken,
  loadStoreAppPushTokens,
  saveStoreAppPushToken,
} from "../src/worker/db/storeAppPushTokenRepo";
import { createTestEnv, type TestEnv } from "./support/testEnv";
import { insertUser } from "./support/users";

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
      ["load", "someone-else", "first", "second", "owner", "intruder", "any"].map((id) =>
        insertUser(db, id),
      ),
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

  it("replaces the owner of a stored token but keeps its first created_at", async () => {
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
    expect(stored.results).toEqual([{ created_at: 1 }]);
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
});
