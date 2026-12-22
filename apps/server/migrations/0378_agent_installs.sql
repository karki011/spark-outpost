ALTER TABLE custom_agents
  ADD COLUMN install_plan jsonb CHECK (install_plan IS NULL OR jsonb_typeof(install_plan) = 'object'),
  ADD COLUMN signing_team text CHECK (char_length(signing_team) BETWEEN 1 AND 200),
  ADD COLUMN registry_checked_at timestamptz,
  ADD COLUMN update_note jsonb CHECK (update_note IS NULL OR jsonb_typeof(update_note) = 'object'),
  ADD COLUMN last_test jsonb CHECK (last_test IS NULL OR jsonb_typeof(last_test) = 'object');

CREATE UNIQUE INDEX custom_agents_one_per_registry_entry
  ON custom_agents (workspace_id, registry_id) WHERE source = 'registry';

CREATE TABLE agent_installs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('install', 'update', 'reinstall')),
  registry_id text NOT NULL CHECK (char_length(registry_id) BETWEEN 1 AND 100),
  agent_id uuid REFERENCES custom_agents (id) ON DELETE CASCADE,
  plan jsonb NOT NULL CHECK (jsonb_typeof(plan) = 'object'),
  icon bytea CHECK (icon IS NULL OR octet_length(icon) BETWEEN 1 AND 65536),
  state text NOT NULL DEFAULT 'starting' CHECK (state IN (
    'starting', 'downloading', 'checking', 'unpacking', 'testing', 'done', 'failed', 'cancelled'
  )),
  folder text CHECK (char_length(folder) BETWEEN 1 AND 4096),
  received_bytes bigint NOT NULL DEFAULT 0 CHECK (received_bytes >= 0),
  total_bytes bigint CHECK (total_bytes > 0),
  failure jsonb CHECK (failure IS NULL OR jsonb_typeof(failure) = 'object'),
  test jsonb CHECK (test IS NULL OR jsonb_typeof(test) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK (kind = 'install' OR agent_id IS NOT NULL),
  CHECK ((state = 'failed') = (failure IS NOT NULL)),
  CHECK ((state IN ('done', 'failed', 'cancelled')) = (finished_at IS NOT NULL))
);

CREATE UNIQUE INDEX agent_installs_one_active ON agent_installs (workspace_id, registry_id)
  WHERE state IN ('starting', 'downloading', 'checking', 'unpacking', 'testing');
CREATE INDEX agent_installs_latest ON agent_installs (workspace_id, registry_id, created_at DESC);
CREATE INDEX agent_installs_agent ON agent_installs (agent_id) WHERE agent_id IS NOT NULL;

CREATE TABLE agent_version_pins (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  registry_id text NOT NULL CHECK (char_length(registry_id) BETWEEN 1 AND 100),
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 100),
  platform text NOT NULL CHECK (platform IN ('darwin-aarch64', 'darwin-x86_64')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, registry_id, version, platform)
);

CREATE TABLE acp_registry_cache (
  url text PRIMARY KEY CHECK (char_length(url) BETWEEN 1 AND 2000),
  body jsonb NOT NULL,
  fetched_at timestamptz NOT NULL
);
