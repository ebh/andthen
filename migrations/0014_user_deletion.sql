-- Deleting your data. A deleted user keeps its row, emptied, because passages and turn positions
-- point at it, so a row may now have neither a sign-in nor a device token once deleted_at is set.
-- A CHECK can only change by rebuilding the table. Times are integer milliseconds since the Unix
-- epoch.
-- Other tables reference users, so the rebuild drops a table they reference. The check on those
-- references waits until the batch commits, when the rows are back. It only counts rows put back
-- into a table named users, so a rename would not settle it.
PRAGMA defer_foreign_keys = true;

CREATE TABLE users_backup AS
SELECT id, clerk_user_id, browser_token_hash, created_at, display_name, display_name_key,
  suspended_at, suggestion_consent_at
FROM users;

DROP TABLE users;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  clerk_user_id TEXT UNIQUE,
  browser_token_hash TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  display_name TEXT,
  display_name_key TEXT
    CHECK ((display_name IS NULL) = (display_name_key IS NULL)),
  suspended_at INTEGER,
  suggestion_consent_at INTEGER,
  deleted_at INTEGER,
  CHECK (
    clerk_user_id IS NOT NULL OR browser_token_hash IS NOT NULL OR deleted_at IS NOT NULL
  )
);

INSERT INTO users (id, clerk_user_id, browser_token_hash, created_at, display_name,
  display_name_key, suspended_at, suggestion_consent_at)
SELECT id, clerk_user_id, browser_token_hash, created_at, display_name, display_name_key,
  suspended_at, suggestion_consent_at
FROM users_backup;

DROP TABLE users_backup;

-- Finds who holds a display name, which no two users share.
CREATE UNIQUE INDEX users_by_display_name_key ON users (display_name_key);

-- A session token still verifies for a while after its Clerk user is deleted. The hash of the
-- Clerk user ID stops such a request making a new user. Nothing here names the emptied user row,
-- and the time is kept only to the day.
CREATE TABLE deleted_clerk_users (
  clerk_user_id_hash TEXT PRIMARY KEY,
  deleted_on INTEGER NOT NULL
);
