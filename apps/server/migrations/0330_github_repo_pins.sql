CREATE TABLE github_repo_pins (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  repo text NOT NULL CHECK (length(repo) <= 200),
  repo_key text NOT NULL CHECK (repo_key = lower(repo)),
  position integer NOT NULL CHECK (position BETWEEN 0 AND 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, repo_key),
  UNIQUE (workspace_id, position)
);
