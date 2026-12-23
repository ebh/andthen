-- How far a participant has read, so that the story page on any of their devices opens at what is
-- new to them. It is private to them. Null until one is saved, so no row needs a backfill.
ALTER TABLE participants ADD COLUMN last_read_passage_id TEXT REFERENCES passages (id);
