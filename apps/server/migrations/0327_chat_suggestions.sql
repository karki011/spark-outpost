ALTER TABLE profiles
  ADD COLUMN chat_suggestions boolean NOT NULL DEFAULT false,
  ADD COLUMN chat_suggestions_tried_on date;

CREATE TABLE chat_reviews (
  conversation_id uuid PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  prompt_version integer NOT NULL,
  state text NOT NULL CHECK (state IN ('labelled', 'refused', 'failed')),
  outcome text CHECK (
    outcome IN ('completed', 'partial', 'blocked', 'failed', 'unresolved', 'unclear')
  ),
  reviewed_through timestamptz NOT NULL,
  labelled_through timestamptz,
  attempts integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX chat_reviews_workspace_idx ON chat_reviews (workspace_id, created_at DESC);

CREATE TABLE chat_review_habits (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES chat_reviews (conversation_id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('repeated_instruction', 'preference', 'correction')),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX chat_review_habits_workspace_idx ON chat_review_habits (workspace_id, created_at DESC);

CREATE TABLE chat_suggestion_runs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  run_id uuid REFERENCES runs (id) ON DELETE SET NULL,
  step text NOT NULL CHECK (step IN ('label', 'suggest')),
  status text NOT NULL CHECK (status IN ('running', 'ready', 'failed')),
  input jsonb NOT NULL,
  error text,
  provider text NOT NULL,
  model text,
  model_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX chat_suggestion_runs_workspace_idx
  ON chat_suggestion_runs (workspace_id, created_at DESC);
CREATE UNIQUE INDEX chat_suggestion_runs_one_running_idx ON chat_suggestion_runs (workspace_id)
  WHERE status = 'running';

CREATE TABLE chat_suggestions (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('draft_skill', 'about_me')),
  title text NOT NULL,
  why text NOT NULL,
  text text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

CREATE INDEX chat_suggestions_workspace_idx ON chat_suggestions (workspace_id, created_at DESC);

CREATE TABLE chat_suggestion_habits (
  suggestion_id uuid NOT NULL REFERENCES chat_suggestions (id) ON DELETE CASCADE,
  habit_id uuid NOT NULL REFERENCES chat_review_habits (id) ON DELETE CASCADE,
  PRIMARY KEY (suggestion_id, habit_id)
);

CREATE UNIQUE INDEX chat_suggestion_habits_habit_idx ON chat_suggestion_habits (habit_id);

CREATE TRIGGER chat_suggestion_runs_insert_change AFTER INSERT ON chat_suggestion_runs
  FOR EACH ROW EXECUTE FUNCTION digest_row_changed();
CREATE TRIGGER chat_suggestion_runs_status_change AFTER UPDATE ON chat_suggestion_runs
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION digest_row_changed();
