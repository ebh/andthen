-- A report can be about an AI suggestion. Suggestions are not stored, so such a report holds the
-- text as the reporter's app sent it. Every report is about a passage or a suggestion, never both.
ALTER TABLE reports ADD COLUMN suggestion_text TEXT
  CHECK ((passage_id IS NULL) <> (suggestion_text IS NULL));
