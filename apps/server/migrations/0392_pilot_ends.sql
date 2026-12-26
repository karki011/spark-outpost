CREATE TABLE pilot_early_ends (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 seconds'),
  PRIMARY KEY (workspace_id, session_id)
);
