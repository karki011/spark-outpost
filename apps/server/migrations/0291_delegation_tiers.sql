CREATE TABLE delegation_tiers (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  provider text NOT NULL,
  tier text NOT NULL CHECK (tier IN ('light', 'medium', 'heavy')),
  model text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, provider, tier)
);
