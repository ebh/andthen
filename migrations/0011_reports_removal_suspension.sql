-- Moderation. A report is one user's complaint about something in a story, which the owner of the
-- service closes once dealt with. A removed passage keeps its text, which readers are no longer
-- sent. A suspended user can no longer write. Times are integer milliseconds since the Unix epoch.
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users (id),
  story_id TEXT NOT NULL REFERENCES stories (id),
  passage_id TEXT REFERENCES passages (id),
  reason TEXT NOT NULL CHECK (
    reason IN (
      'hate_harassment_threats',
      'sexual_content',
      'violence_self_harm_terrorism',
      'copied_work',
      'other'
    )
  ),
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  created_at INTEGER NOT NULL
);

-- One report of a passage per user, so that a repeat finds the first one.
CREATE UNIQUE INDEX reports_by_reporter_id_passage_id ON reports (reporter_id, passage_id)
  WHERE passage_id IS NOT NULL;

-- Moves a user's reports when two users are merged. The unique index above skips rows with no
-- passage, so it cannot serve this.
CREATE INDEX reports_by_reporter_id ON reports (reporter_id);

-- Closes a passage's reports when the passage is removed.
CREATE INDEX reports_by_passage_id ON reports (passage_id);

-- Lists the open reports, oldest first.
CREATE INDEX reports_by_created_at ON reports (created_at) WHERE status = 'open';

ALTER TABLE passages ADD COLUMN removed_at INTEGER;
ALTER TABLE users ADD COLUMN suspended_at INTEGER;
