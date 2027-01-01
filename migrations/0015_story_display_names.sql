-- A display name belongs to one story. Each participant gets a name of their own, which no other
-- writer of that story may use, and the name on a user becomes the default name: what is filled in
-- for them next time. Both columns stay null for a participant whose user deleted their data, and
-- for one the previous Worker adds while this migration goes out, whose name is read from the user.
ALTER TABLE participants ADD COLUMN display_name TEXT;
ALTER TABLE participants ADD COLUMN display_name_key TEXT;

-- Every story keeps showing the names it shows today, a leaver's included.
UPDATE participants SET
  display_name = (SELECT display_name FROM users WHERE users.id = participants.user_id),
  display_name_key = (SELECT display_name_key FROM users WHERE users.id = participants.user_id);

-- Two people may use the same default name.
DROP INDEX users_by_display_name_key;
