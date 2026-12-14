CREATE TABLE teammate_memory_lines (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  teammate_id uuid NOT NULL REFERENCES teammates (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 200 AND body = btrim(body)),
  body_key text NOT NULL,
  source text NOT NULL CHECK (source IN ('chat', 'user')),
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  message_id uuid REFERENCES messages (id) ON DELETE SET NULL,
  position integer NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (teammate_id, body_key)
);

CREATE INDEX teammate_memory_lines_teammate_idx
  ON teammate_memory_lines (teammate_id, position);
CREATE INDEX teammate_memory_lines_conversation_idx
  ON teammate_memory_lines (conversation_id) WHERE conversation_id IS NOT NULL;
CREATE INDEX teammate_memory_lines_message_idx
  ON teammate_memory_lines (message_id) WHERE message_id IS NOT NULL;

CREATE TABLE memory_operations (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  input_hash text NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('spark', 'about_me')),
  teammate_id uuid REFERENCES teammates (id) ON DELETE SET NULL,
  teammate_name text,
  outcome text NOT NULL CHECK (outcome IN (
    'added', 'duplicate', 'full', 'secret', 'forgotten', 'target_mismatch', 'invalid'
  )),
  reason text,
  line_id uuid,
  line_revision integer,
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  run_id uuid REFERENCES runs (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz,
  PRIMARY KEY (workspace_id, operation_id)
);

CREATE INDEX memory_operations_conversation_idx
  ON memory_operations (conversation_id, created_at) WHERE conversation_id IS NOT NULL;
CREATE INDEX memory_operations_teammate_idx
  ON memory_operations (teammate_id) WHERE teammate_id IS NOT NULL;
CREATE INDEX memory_operations_run_idx
  ON memory_operations (run_id) WHERE run_id IS NOT NULL;
