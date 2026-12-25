import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { z } from "zod";

import { applyMigration, createTestEnv, type TestEnv } from "../testing/testEnv";

const MIGRATION = "0014_user_deletion.sql";

const rowsSchema = z.array(z.record(z.string(), z.unknown()));
const namesSchema = z.array(z.object({ name: z.string() }));
const countSchema = z.array(z.object({ total: z.number() }));

describe(`migration ${MIGRATION}`, () => {
  let testEnv: TestEnv;
  let db: D1Database;
  let before: Record<string, unknown>;

  beforeAll(async () => {
    testEnv = await createTestEnv({ migrateBefore: MIGRATION });
    db = testEnv.env.DB;
    await seedEveryTableThatReferencesUsers(db);
    before = await everyRow(db);
    await applyMigration(db, MIGRATION);
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  // Keeps the seed honest: a later table that points at users fails here until it is seeded.
  it("was seeded with a row in every table that references users", async () => {
    const referencing = (
      await Promise.all(
        (await tableNames(db)).map(async (name) => {
          const keys = await db
            .prepare(`SELECT 1 FROM pragma_foreign_key_list('${name}') WHERE "table" = 'users'`)
            .all();

          return keys.results.length > 0 ? [name] : [];
        }),
      )
    ).flat();
    const empty = await Promise.all(
      referencing.map(async (name) => {
        const counted = await db.prepare(`SELECT COUNT(*) AS total FROM ${name}`).all();

        return countSchema.parse(counted.results)[0]?.total === 0 ? name : null;
      }),
    );

    expect(referencing.length).toBeGreaterThan(0);
    expect(empty.filter((name) => name !== null)).toEqual([]);
  });

  it("keeps every row of every table and leaves no broken reference", async () => {
    const after = await everyRow(db);
    const users = rowsSchema.parse(before["users"]);

    expect(after).toEqual({
      ...before,
      users: users.map((user) => Object.assign({ deleted_at: null }, user)),
    });
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  });

  it("lets a user have no sign-in and no device token only once deleted", async () => {
    onTestFinished(async () => {
      await db.prepare("DELETE FROM users WHERE id = 'gone'").run();
    });

    await expect(insertBareUser(db, "nobody", null)).rejects.toThrow("CHECK constraint failed");
    await insertBareUser(db, "gone", 1);
  });

  // The rebuild recreates these by hand, so each is tried.
  it.each([
    ["display name key", "display_name, display_name_key", "'Ana', 'ana'"],
    ["Clerk user ID", "clerk_user_id", "'clerk-cy'"],
    ["device token hash", "browser_token_hash", "'hash-ana'"],
  ])("still refuses a second user with the same %s", async (_what, columns, values) => {
    const insert = db.prepare(
      `INSERT INTO users (id, created_at, deleted_at, ${columns}) VALUES ('copy', 0, 1, ${values})`,
    );

    await expect(insert.run()).rejects.toThrow("UNIQUE constraint failed");
  });

  it("still refuses a display name without its key", async () => {
    const insert = db.prepare(
      "INSERT INTO users (id, created_at, deleted_at, display_name) VALUES ('half', 0, 1, 'Dee')",
    );

    await expect(insert.run()).rejects.toThrow("CHECK constraint failed");
  });
});

function insertBareUser(db: D1Database, id: string, deletedAt: number | null) {
  return db
    .prepare("INSERT INTO users (id, created_at, deleted_at) VALUES (?, 0, ?)")
    .bind(id, deletedAt)
    .run();
}

async function tableNames(db: D1Database): Promise<string[]> {
  const tables = await db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
         AND name <> 'deleted_clerk_users' ORDER BY name`,
    )
    .all();

  return namesSchema.parse(tables.results).map(({ name }) => name);
}

async function everyRow(db: D1Database): Promise<Record<string, unknown>> {
  const rows = await Promise.all(
    (await tableNames(db)).map(async (name) => {
      const selected = await db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all();

      return [name, selected.results] as const;
    }),
  );

  return Object.fromEntries(rows);
}

async function seedEveryTableThatReferencesUsers(db: D1Database): Promise<void> {
  await db.batch(
    [
      `INSERT INTO users (id, browser_token_hash, clerk_user_id, display_name, display_name_key,
         created_at, suspended_at, suggestion_consent_at) VALUES
         ('ana', 'hash-ana', NULL, 'Ana', 'ana', 1, NULL, 2),
         ('cy', NULL, 'clerk-cy', 'Cy', 'cy', 3, 4, NULL)`,
      "INSERT INTO stories (id, created_at) VALUES ('aaaaa', 1)",
      `INSERT INTO participants (id, story_id, position, user_id, joined_at)
         VALUES ('p-ana', 'aaaaa', 0, 'ana', 5)`,
      `INSERT INTO passages (id, story_id, author_id, seq, text, created_at)
         VALUES ('s1', 'aaaaa', 'ana', 1, 'Once.', 6)`,
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
         VALUES ('https://push.test/ana', 'ana', 'k', 'a', 7)`,
      "INSERT INTO store_app_push_tokens (token, user_id, created_at) VALUES ('t', 'ana', 8)",
      `INSERT INTO legal_document_acceptances
         (id, user_id, legal_document_id, version, accepted_at)
         VALUES ('l1', 'ana', 'terms-of-service', 1, 9)`,
      `INSERT INTO blocks (id, user_id, blocked_user_id, created_at)
         VALUES ('b1', 'ana', 'cy', 10)`,
      `INSERT INTO reports (id, reporter_id, story_id, passage_id, reason, status, created_at)
         VALUES ('r1', 'cy', 'aaaaa', 's1', 'other', 'open', 11)`,
    ].map((sql) => db.prepare(sql)),
  );
}
