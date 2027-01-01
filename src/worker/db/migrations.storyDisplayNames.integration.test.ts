import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyMigration, createTestEnv, type TestEnv } from "../testing/testEnv";

const MIGRATION = "0015_story_display_names.sql";

describe(`migration ${MIGRATION}`, () => {
  let testEnv: TestEnv;
  let db: D1Database;

  beforeAll(async () => {
    testEnv = await createTestEnv({ migrateBefore: MIGRATION });
    db = testEnv.env.DB;
    await db.batch([
      db.prepare("INSERT INTO stories (id, created_at) VALUES ('aaaaa', 1), ('bbbbb', 1)"),
      db.prepare(
        `INSERT INTO users (id, browser_token_hash, created_at, display_name, display_name_key,
           deleted_at) VALUES
           ('ana', 'hash-ana', 1, 'Ana', 'ana', NULL),
           ('ben', 'hash-ben', 1, 'Ben', 'ben', NULL),
           ('gone', NULL, 1, NULL, NULL, 5),
           ('new', 'hash-new', 1, NULL, NULL, NULL)`,
      ),
      // After a merge Ana has two rows in one story.
      db.prepare(
        `INSERT INTO participants (id, story_id, position, user_id, joined_at, left_at) VALUES
           ('a-ana', 'aaaaa', 0, 'ana', 1, NULL),
           ('a-ana-merged', 'aaaaa', 1, 'ana', 2, 3),
           ('a-ben-left', 'aaaaa', 2, 'ben', 2, 3),
           ('a-gone', 'aaaaa', 3, 'gone', 2, 3),
           ('b-ana', 'bbbbb', 0, 'ana', 1, NULL)`,
      ),
    ]);
    await applyMigration(db, MIGRATION);
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("gives every participant the name their story shows, and a deleted user's none", async () => {
    const rows = await db
      .prepare(
        "SELECT id, display_name AS name, display_name_key AS key FROM participants ORDER BY id",
      )
      .all();

    expect(rows.results).toEqual([
      { id: "a-ana", name: "Ana", key: "ana" },
      { id: "a-ana-merged", name: "Ana", key: "ana" },
      { id: "a-ben-left", name: "Ben", key: "ben" },
      { id: "a-gone", name: null, key: null },
      { id: "b-ana", name: "Ana", key: "ana" },
    ]);
  });

  it("keeps the names on users, and lets two of them have the same", async () => {
    await db
      .prepare("UPDATE users SET display_name = 'Ana', display_name_key = 'ana' WHERE id = 'new'")
      .run();

    const rows = await db.prepare("SELECT id, display_name AS name FROM users ORDER BY id").all();
    expect(rows.results).toEqual([
      { id: "ana", name: "Ana" },
      { id: "ben", name: "Ben" },
      { id: "gone", name: null },
      { id: "new", name: "Ana" },
    ]);
  });
});
