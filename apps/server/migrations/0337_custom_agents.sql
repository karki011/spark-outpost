CREATE TABLE custom_agents (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  source text NOT NULL CHECK (source IN ('registry', 'command')),
  registry_id text CHECK (char_length(registry_id) BETWEEN 1 AND 200),
  version text CHECK (char_length(version) BETWEEN 1 AND 100),
  sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  command text NOT NULL CHECK (char_length(command) BETWEEN 1 AND 4096),
  args text[] NOT NULL DEFAULT '{}' CHECK (cardinality(args) <= 64),
  env jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(env) = 'object'),
  secret_env_keys text[] NOT NULL DEFAULT '{}' CHECK (cardinality(secret_env_keys) <= 64),
  icon bytea CHECK (icon IS NULL OR octet_length(icon) BETWEEN 1 AND 65536),
  install_folder text CHECK (char_length(install_folder) BETWEEN 1 AND 4096),
  probe jsonb CHECK (probe IS NULL OR jsonb_typeof(probe) = 'object'),
  update_available text CHECK (char_length(update_available) BETWEEN 1 AND 100),
  default_model text CHECK (char_length(default_model) BETWEEN 1 AND 200),
  default_mode text CHECK (char_length(default_mode) BETWEEN 1 AND 200),
  default_effort text CHECK (char_length(default_effort) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source = 'command' OR registry_id IS NOT NULL)
);

CREATE INDEX custom_agents_workspace_idx ON custom_agents (workspace_id, created_at);

ALTER TABLE conversations
  ADD COLUMN acp_agent_id uuid REFERENCES custom_agents (id) ON DELETE SET NULL;
CREATE INDEX conversations_acp_agent_idx ON conversations (acp_agent_id)
  WHERE acp_agent_id IS NOT NULL;

ALTER TABLE profiles
  ADD COLUMN default_acp_agent_id uuid REFERENCES custom_agents (id) ON DELETE SET NULL;

ALTER TABLE runs
  ADD COLUMN acp_agent_id uuid REFERENCES custom_agents (id) ON DELETE SET NULL;
CREATE INDEX runs_acp_agent_idx ON runs (acp_agent_id) WHERE acp_agent_id IS NOT NULL;
