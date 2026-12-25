-- Cloudflare D1 schema for private benchmark submissions.
-- Run with: npx wrangler d1 execute ai-benchmark-db --remote --file=./schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL DEFAULT '',
  test_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  answers_json TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'locked', 'reviewed'))
);

CREATE INDEX IF NOT EXISTS idx_submissions_test_round
  ON submissions(test_id, round_id);

CREATE INDEX IF NOT EXISTS idx_submissions_submitted_at
  ON submissions(submitted_at);

CREATE TABLE IF NOT EXISTS submission_events (
  event_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_at TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (submission_id) REFERENCES submissions(id)
);

CREATE INDEX IF NOT EXISTS idx_submission_events_submission
  ON submission_events(submission_id);
