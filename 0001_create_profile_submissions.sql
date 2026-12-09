-- 0001_create_profile_submissions.sql
-- Initial schema: one table for submitted entity profiles.
-- No user accounts, roles, sessions, invitations, or approval workflow.

CREATE TABLE IF NOT EXISTS profile_submissions (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  ),
  entity_name TEXT NOT NULL,
  profile_data TEXT NOT NULL CHECK (json_valid(profile_data)),
  notification_status TEXT NOT NULL DEFAULT 'not_configured'
    CHECK (notification_status IN (
      'not_configured',
      'pending',
      'sent',
      'failed'
    ))
);

CREATE INDEX IF NOT EXISTS idx_profile_submissions_created_at
  ON profile_submissions (created_at);
