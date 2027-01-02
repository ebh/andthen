-- Someone who has started writing in a waiting story can hold its turn before they join. Nobody can
-- do so yet, so every story starts with no reservation.
--
-- reserved_user_id and reserved_position say who holds the turn and their place in the turn order.
-- reserved_until is when the next writer's turn starts, and null until a writer waits for it.
-- reserved_emptied_at is when their text box became empty, and null while it holds words.
-- writing_turn_started_at equals turn_started_at once the turn holder has started writing, so a new
-- turn clears it without a write. Times are in epoch ms.
ALTER TABLE stories ADD COLUMN reserved_user_id TEXT REFERENCES users (id);
ALTER TABLE stories ADD COLUMN reserved_position INTEGER;
ALTER TABLE stories ADD COLUMN reserved_until INTEGER;
ALTER TABLE stories ADD COLUMN reserved_emptied_at INTEGER;
ALTER TABLE stories ADD COLUMN writing_turn_started_at INTEGER;

-- Finds the reservations of a user who is suspended, deleted or merged.
CREATE INDEX stories_by_reserved_user ON stories (reserved_user_id)
  WHERE reserved_user_id IS NOT NULL;

-- The second step of 0015. A participant the Worker from before it added has no name of their own
-- yet, and one whose user that Worker deleted still has theirs.
UPDATE participants SET
  display_name = (SELECT display_name FROM users WHERE users.id = participants.user_id),
  display_name_key = (SELECT display_name_key FROM users WHERE users.id = participants.user_id)
WHERE display_name IS NULL;

UPDATE participants SET display_name = NULL, display_name_key = NULL
WHERE user_id IN (SELECT id FROM users WHERE deleted_at IS NOT NULL);
