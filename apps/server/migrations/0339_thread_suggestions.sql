ALTER TABLE chat_asks DROP CONSTRAINT IF EXISTS chat_asks_kind_check;
ALTER TABLE chat_asks
  ADD CONSTRAINT chat_asks_kind_check
  CHECK (kind IN ('task', 'message', 'reply', 'report', 'wrap_up', 'suggestion'));

CREATE UNIQUE INDEX chat_asks_one_suggestion_per_run ON chat_asks (from_run_id)
  WHERE kind = 'suggestion';

CREATE TABLE thread_suggestions (
  id uuid PRIMARY KEY,
  ask_id uuid NOT NULL REFERENCES chat_asks (id) ON DELETE CASCADE,
  position integer NOT NULL,
  title text NOT NULL,
  line text NOT NULL,
  conversation_id uuid NOT NULL,
  claimed_at timestamptz,
  started_at timestamptz,
  started_by text CHECK (started_by IN ('user', 'agent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT thread_suggestions_position UNIQUE (ask_id, position),
  CONSTRAINT thread_suggestions_thread UNIQUE (conversation_id)
);
