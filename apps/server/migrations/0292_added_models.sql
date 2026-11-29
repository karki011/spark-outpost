CREATE TABLE added_models (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  provider text NOT NULL,
  model text NOT NULL,
  tier text NOT NULL CHECK (tier IN ('small', 'mid', 'top', 'frontier')),
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, provider, model)
);
