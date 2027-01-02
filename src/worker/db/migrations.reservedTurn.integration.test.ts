import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyMigration, createTestEnv, type TestEnv } from "../testing/testEnv";

const MIGRATION = "0016_reserved_turn.sql";

describe(`migration ${MIGRATION}`, () => {
  let testEnv: TestEnv;
  let db: D1Database;

  beforeAll(async () => {
    testEnv = await createTestEnv({ migrateBefore: MIGRATION });
    db = testEnv.env.DB;
    await db.batch([
      db.prepare(
        `INSERT INTO stories (id, created_at, current_position, turn_started_at, turn_version)
         VALUES ('aaaaa', 1, 1, 7, 3)`,
      ),
      db.prepare(
        `INSERT INTO users (id, browser_token_hash, created_at, display_name, display_name_key,
           deleted_at) VALUES
           ('ana', 'hash-ana', 1, 'Ana', 'ana', NULL),
           ('gone', NULL, 1, NULL, NULL, 5)`,
      ),
      db.prepare(
        `INSERT INTO participants (id, story_id, position, user_id, joined_at, left_at,
           display_name, display_name_key) VALUES
           ('unnamed', 'aaaaa', 0, 'ana', 1, 2, NULL, NULL),
           ('named', 'aaaaa', 1, 'ana', 3, NULL, 'Annie', 'annie'),
           ('deleted', 'aaaaa', 2, 'gone', 2, 3, 'Gone', 'gone')`,
      ),
    ]);
    await applyMigration(db, MIGRATION);
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("keeps the turn of every story, and reserves none", async () => {
    const rows = await db
      .prepare(
        `SELECT current_position AS holder, turn_started_at AS startedAt, turn_version AS version,
           reserved_user_id AS reserver, reserved_position AS position, reserved_until AS until,
           reserved_emptied_at AS emptiedAt, writing_turn_started_at AS writing FROM stories`,
      )
      .all();

    expect(rows.results).toEqual([
      {
        holder: 1,
        startedAt: 7,
        version: 3,
        reserver: null,
        position: null,
        until: null,
        emptiedAt: null,
        writing: null,
      },
    ]);
  });

  it("names every participant without a name, and leaves a deleted user with none", async () => {
    const rows = await db
      .prepare(
        "SELECT id, display_name AS name, display_name_key AS key FROM participants ORDER BY id",
      )
      .all();

    expect(rows.results).toEqual([
      { id: "deleted", name: null, key: null },
      { id: "named", name: "Annie", key: "annie" },
      { id: "unnamed", name: "Ana", key: "ana" },
    ]);
  });
});
