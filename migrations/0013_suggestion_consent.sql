-- Suggestion consent. Story text goes to the AI model for a user only once they have agreed, so
-- the time they first did is kept. Times are integer milliseconds since the Unix epoch.
ALTER TABLE users ADD COLUMN suggestion_consent_at INTEGER;
