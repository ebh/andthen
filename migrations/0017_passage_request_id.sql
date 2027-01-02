-- A send can lose its answer after the passage is saved. The page names each send, so that the
-- same one sent again finds the passage it made and adds nothing. Null for a passage sent without
-- a request ID. The index is partial and new, so the previous Worker's inserts are unaffected.
ALTER TABLE passages ADD COLUMN request_id TEXT;

CREATE UNIQUE INDEX passages_by_author_request ON passages (author_id, request_id)
  WHERE request_id IS NOT NULL;
