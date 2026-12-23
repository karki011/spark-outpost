CREATE TABLE meeting_prep (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  goal text NOT NULL,
  user_notes text NOT NULL,
  attachment_ids uuid[] NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, event_key)
);
