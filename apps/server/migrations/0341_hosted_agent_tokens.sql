CREATE TABLE hosted_agent_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES hosted_users (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  repositories text[] NOT NULL CHECK (cardinality(repositories) BETWEEN 1 AND 20),
  scopes text[] NOT NULL CHECK (
    cardinality(scopes) >= 1
    AND scopes <@ ARRAY['run:create', 'run:read', 'run:followup']::text[]
  ),
  pull_requests boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX hosted_agent_tokens_user ON hosted_agent_tokens (user_id);
CREATE INDEX hosted_agent_tokens_expiry ON hosted_agent_tokens (expires_at);

ALTER TABLE hosted_chat_owners
  ADD COLUMN agent_token_id uuid REFERENCES hosted_agent_tokens (id) ON DELETE SET NULL;
CREATE INDEX hosted_chat_owners_agent_token ON hosted_chat_owners (agent_token_id);

CREATE TABLE hosted_agent_callbacks (
  conversation_id uuid PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  token_id uuid REFERENCES hosted_agent_tokens (id) ON DELETE CASCADE,
  url text NOT NULL CHECK (char_length(url) BETWEEN 1 AND 500),
  sent_key text,
  pending_key text,
  attempts integer NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT now(),
  quiet_seconds integer NOT NULL DEFAULT 15,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hosted_agent_callbacks_next ON hosted_agent_callbacks (next_at);

ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_source_check;
ALTER TABLE runs
  ADD CONSTRAINT runs_source_check
  CHECK (source IN (
    'ui', 'e2e', 'bench', 'digest', 'ticket', 'pr_follow_up', 'queue', 'slack',
    'agent_cycle', 'spark_rule', 'voice', 'assistant', 'pages', 'workflow', 'chat', 'hosted',
    'hosted_agent'
  ));
