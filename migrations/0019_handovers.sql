-- Browser-to-app handover. A user can have more than one device without an account, and a browser
-- can hand its user to the app with a secret that works once. Times are integer milliseconds since
-- the Unix epoch.
-- The foreign keys have no ON DELETE action: rebuilding users, as 0014 did, would then empty rows
-- here.

-- A device token beyond the one in users.browser_token_hash. A token is in one place or the other.
CREATE TABLE device_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  linked_by TEXT NOT NULL CHECK (linked_by IN ('app_started', 'page_started', 'typed')),
  created_at INTEGER NOT NULL
);

-- Finds every device of a user when one of them stops being theirs.
CREATE INDEX device_tokens_by_user ON device_tokens (user_id);

CREATE TABLE handovers (
  secret_hash TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('app_started', 'page_started', 'typed')),
  challenge TEXT,
  user_id TEXT NOT NULL REFERENCES users (id),
  story_id TEXT REFERENCES stories (id),
  browser_token_hash TEXT NOT NULL,
  unsent_passage TEXT,
  used_by_token_hash TEXT,
  merged_stories INTEGER NOT NULL DEFAULT 0 CHECK (merged_stories IN (0, 1)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK ((type = 'app_started') = (challenge IS NOT NULL))
);

-- Finds a user's other handovers when one is made or the user's devices change.
CREATE INDEX handovers_by_user ON handovers (user_id);

ALTER TABLE users ADD COLUMN moved_to_app_at INTEGER;
