ALTER TABLE profiles ADD COLUMN check_threads boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN thread_reviewer jsonb;

ALTER TABLE chat_asks DROP CONSTRAINT IF EXISTS chat_asks_kind_check;
ALTER TABLE chat_asks ADD CONSTRAINT chat_asks_kind_check
  CHECK (kind IN ('task','message','reply','report','wrap_up','suggestion','check_findings'));

CREATE TABLE thread_checks (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  task_ask_id uuid NOT NULL REFERENCES chat_asks(id) ON DELETE CASCADE,
  round text NOT NULL CHECK (round IN ('check','confirm')),
  state text NOT NULL CHECK (state IN ('pending','running','done','skipped','failed')),
  reviewer jsonb,
  run_id uuid REFERENCES runs(id) ON DELETE SET NULL,
  chat_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  snapshot_ref text,
  base text,
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  verdict text CHECK (verdict IN ('pass','findings','fixed','open','not_checked')),
  reason text,
  tokens bigint,
  cost_usd numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (task_ask_id, round)
);

CREATE INDEX thread_checks_open ON thread_checks (state) WHERE state IN ('pending','running');
CREATE INDEX thread_checks_conversation ON thread_checks (conversation_id);
