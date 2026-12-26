---
paths:
  - "migrations/**"
  - "src/worker/db/migrations.*.integration.test.ts"
---

# Migration rules

How to write the SQL of a migration. `database.md` covers the other half: keeping the Zod table schemas and `docs/database.md` in step with it.

## Rules

- **A migration is a new file, `NNNN_snake_case.sql`, numbered after the last one.** Never edit an applied migration.
  - Open it with a comment saying what changes and why. Times are integer milliseconds since the Unix epoch.
- **The previous Worker must run against the migrated database.** A deploy migrates first, and the old Worker serves until the new one is out, or for longer if the build fails.
  - Renaming or replacing a column or table takes three pull requests. Each merges only after the one before has deployed.
    1. Add the new form, which may be empty. The code writes both forms and still reads the old one.
    2. Copy the old form to the new one for every row, and let the old one be empty. The code uses only the new form.
    3. Drop the old form.
  - Dropping one with no replacement takes two: the code stops using it, and the old form may be empty, then the drop.
  - Never roll the Worker back past the deploy that leaves an old form empty. The Worker before it can't read the new rows.
  - A constraint the previous Worker's writes can break, such as `UNIQUE` or a `CHECK`, comes one deploy after the code that keeps to it.
  - A new `NOT NULL` column has a default that is true for every row, because the previous Worker's inserts don't name it. With no such default, make it nullable, read null as "not filled in", and make it `NOT NULL` in a later pull request.
- **Stored data survives a migration.** Every row already stored still parses with its table schema, or the migration backfills it. Delete people's data only when that is the purpose of the change.
- **Use `ALTER TABLE` when it can do the job.**
  - `ADD COLUMN` works in place. So do `RENAME TO` and `RENAME COLUMN`, for a name the previous Worker doesn't use, such as `<table>_new` in a rebuild.
  - `ADD COLUMN` cannot add `UNIQUE` or a primary key, and a `NOT NULL` column needs a default. Add uniqueness with a separate `CREATE UNIQUE INDEX`.
  - `DROP COLUMN` fails while the column is in a key, a `UNIQUE` constraint, an index, a foreign key or a `CHECK`. That change is a rebuild.
- **A rebuild copies the rows to a new table.**
  - When other tables reference the table: set `PRAGMA defer_foreign_keys = true`, copy the rows into a backup table, drop the table, create it again, insert from the backup into the table under its own name, drop the backup, then recreate its indexes. `0014_user_deletion.sql` is the worked example.
    - Why: the deferred check settles only on rows put back into a table with that name, so a rename would not settle it.
  - When nothing references the table: create `<table>_new`, copy, drop the old table, then rename the new one.
  - Recreate every index and constraint the old table had, unless the change drops it.
- **D1 applies one migration file as one transaction.** Do not write `BEGIN` or `COMMIT`.
- **A backfill fills every new `NOT NULL` column and gives the same result in every environment.**
  - Order by a stable key and break ties with `id`.
  - Make new IDs with `lower(hex(randomblob(16)))`.
- **Name an index `<table>_by_<columns>`,** and comment the query that needs it.
- **A migration that moves or derives data has `src/worker/db/migrations.<name>.integration.test.ts`.**
  - Model it on `src/worker/db/migrations.users.integration.test.ts`: `createTestEnv({ migrateBefore })`, seed rows, `applyMigration`, then check the rows.
  - Seed the awkward cases: a row with nothing to move, a tie, a left participant.
- **When a backfill depends on what live data holds, check live data before merge.**
  - Examples: name clashes, nulls, lengths.
  - Write read-only queries that count the problem rows. Put them in the PR description for the owner to run with `wrangler d1 execute --remote`.
  - Merge only after they report zero, or the owner has decided what to do about the rest.
- **A migration can make a legal document false without adding a column.** Changing existing rows, or who can see them, counts. See `legal-impact.md`.
