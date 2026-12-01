CREATE TABLE work_items (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL UNIQUE REFERENCES conversations (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  source text NOT NULL CHECK (source IN ('user')),
  source_key text CHECK (char_length(source_key) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CONSTRAINT work_items_closed_at CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX work_items_source_key ON work_items (workspace_id, source, source_key)
  WHERE source_key IS NOT NULL;
CREATE INDEX work_items_workspace ON work_items (workspace_id, status, updated_at DESC);

CREATE TABLE work_events (
  id uuid PRIMARY KEY,
  work_item_id uuid NOT NULL REFERENCES work_items (id) ON DELETE CASCADE,
  kind text NOT NULL
    CHECK (kind IN ('opened', 'status_changed', 'closed', 'reopened', 'title_changed')),
  cause text NOT NULL CHECK (cause IN ('user')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX work_events_item ON work_events (work_item_id, created_at);
