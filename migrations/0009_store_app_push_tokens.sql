-- An installed app's push token, which Expo's push service uses to reach it. Web Push keeps its
-- own table because a browser subscription has keys a token does not. A token belongs to a user
-- and covers every story the user is in. Times are integer milliseconds since the Unix epoch.
CREATE TABLE store_app_push_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  created_at INTEGER NOT NULL
);

-- Finds a user's tokens when they are handed the turn.
CREATE INDEX store_app_push_tokens_by_user ON store_app_push_tokens (user_id);
