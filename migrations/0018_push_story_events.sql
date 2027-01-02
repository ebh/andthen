-- A device can ask to be told of new passages and new writers, not only of its user's turn.
-- Every stored row keeps to turn notifications: 0 until its app asks for the rest.
ALTER TABLE push_subscriptions ADD COLUMN all_story_events INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_app_push_tokens ADD COLUMN all_story_events INTEGER NOT NULL DEFAULT 0;
