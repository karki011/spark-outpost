CREATE TABLE hosted_provider_keys (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('claude', 'zai')),
  key_id uuid NOT NULL,
  set_by uuid REFERENCES hosted_users (id) ON DELETE SET NULL,
  set_by_name text CHECK (char_length(set_by_name) BETWEEN 1 AND 320),
  set_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, provider)
);

CREATE TABLE hosted_audit (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id uuid REFERENCES hosted_users (id) ON DELETE SET NULL,
  email text CHECK (char_length(email) BETWEEN 3 AND 320),
  role text CHECK (role IN ('admin', 'member', 'local')),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 40),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX hosted_audit_workspace_idx ON hosted_audit (workspace_id, created_at);
