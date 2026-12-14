ALTER TABLE profiles
  ADD COLUMN memory_suggestions boolean NOT NULL DEFAULT false,
  ADD COLUMN memory_suggestions_since timestamptz;

ALTER TABLE runs
  ADD COLUMN acting_teammate_id uuid REFERENCES teammates (id) ON DELETE SET NULL;

CREATE INDEX runs_acting_teammate_idx
  ON runs (acting_teammate_id) WHERE acting_teammate_id IS NOT NULL;

CREATE TABLE memory_review_state (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
  epoch integer NOT NULL DEFAULT 0,
  day date,
  batches integer NOT NULL DEFAULT 0 CHECK (batches >= 0),
  habits_through timestamptz
);

CREATE TABLE memory_reviews (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  day date NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  chats_read integer NOT NULL DEFAULT 0 CHECK (chats_read >= 0),
  proposed integer NOT NULL DEFAULT 0 CHECK (proposed BETWEEN 0 AND 20),
  UNIQUE (workspace_id, day)
);

CREATE TABLE memory_suggestions (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  review_id uuid REFERENCES memory_reviews (id) ON DELETE SET NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('about_me', 'spark')),
  teammate_id uuid REFERENCES teammates (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 200 AND body = btrim(body)),
  body_key text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'accepted', 'dismissed', 'expired', 'withdrawn')),
  operation_id uuid,
  saved_key_hash text,
  created_at timestamptz NOT NULL,
  decided_at timestamptz,
  CHECK ((target_kind = 'spark') = (teammate_id IS NOT NULL)),
  CHECK ((status = 'open') = (decided_at IS NULL))
);

CREATE UNIQUE INDEX memory_suggestions_open_about_me_idx
  ON memory_suggestions (workspace_id, body_key) WHERE status = 'open' AND teammate_id IS NULL;
CREATE UNIQUE INDEX memory_suggestions_open_spark_idx
  ON memory_suggestions (teammate_id, body_key)
  WHERE status = 'open' AND teammate_id IS NOT NULL;
CREATE INDEX memory_suggestions_workspace_idx ON memory_suggestions (workspace_id, status);
CREATE INDEX memory_suggestions_teammate_idx
  ON memory_suggestions (teammate_id) WHERE teammate_id IS NOT NULL;
CREATE INDEX memory_suggestions_review_idx
  ON memory_suggestions (review_id) WHERE review_id IS NOT NULL;
CREATE INDEX memory_suggestions_operation_idx
  ON memory_suggestions (workspace_id, operation_id) WHERE operation_id IS NOT NULL;

CREATE TABLE memory_suggestion_evidence (
  suggestion_id uuid NOT NULL REFERENCES memory_suggestions (id) ON DELETE CASCADE,
  habit_id uuid NOT NULL REFERENCES chat_review_habits (id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (suggestion_id, habit_id),
  UNIQUE (suggestion_id, message_id)
);

CREATE INDEX memory_suggestion_evidence_habit_idx ON memory_suggestion_evidence (habit_id);
CREATE INDEX memory_suggestion_evidence_message_idx ON memory_suggestion_evidence (message_id);

CREATE TABLE memory_suppressions (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  teammate_id uuid REFERENCES teammates (id) ON DELETE CASCADE,
  key_hash text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('dismissed', 'edited', 'removed', 'undone', 'expired')),
  until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((reason = 'expired') = (until IS NOT NULL))
);

CREATE UNIQUE INDEX memory_suppressions_about_me_idx
  ON memory_suppressions (workspace_id, key_hash) WHERE teammate_id IS NULL;
CREATE UNIQUE INDEX memory_suppressions_spark_idx
  ON memory_suppressions (teammate_id, key_hash) WHERE teammate_id IS NOT NULL;
