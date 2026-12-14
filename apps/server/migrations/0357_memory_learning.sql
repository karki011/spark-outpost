ALTER TABLE profiles
  ADD COLUMN memory_learning boolean NOT NULL DEFAULT false;

ALTER TABLE memory_review_state
  ADD COLUMN consolidated_week date;

ALTER TABLE memory_reviews
  ADD COLUMN applied integer NOT NULL DEFAULT 0 CHECK (applied >= 0),
  ADD CONSTRAINT memory_reviews_changes_check CHECK (proposed + applied <= 20);

CREATE TABLE memory_learned (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  teammate_id uuid REFERENCES teammates (id) ON DELETE CASCADE,
  category text NOT NULL,
  value text NOT NULL,
  status text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate', 'active', 'paused')),
  pause_reason text
    CHECK (pause_reason IN ('stale', 'conflict', 'unsupported', 'duplicate')),
  paused_at timestamptz,
  review_id uuid REFERENCES memory_reviews (id) ON DELETE SET NULL,
  operation_id uuid,
  saved_at timestamptz,
  last_supported_at timestamptz,
  created_at timestamptz NOT NULL,
  CHECK ((category, value) IN (
    ('reply_length', 'short'), ('reply_length', 'detailed'),
    ('pr_summary_length', 'short'), ('pr_summary_length', 'detailed'),
    ('bullets', 'use'), ('bullets', 'avoid'),
    ('summary_order', 'first'), ('summary_order', 'last')
  )),
  CHECK ((status = 'paused') = (pause_reason IS NOT NULL)),
  CHECK ((status = 'paused') = (paused_at IS NOT NULL)),
  CHECK ((status = 'candidate') = (saved_at IS NULL)),
  CHECK ((status = 'candidate') = (operation_id IS NULL))
);

CREATE UNIQUE INDEX memory_learned_about_me_idx
  ON memory_learned (workspace_id, category, value) WHERE teammate_id IS NULL;
CREATE UNIQUE INDEX memory_learned_spark_idx
  ON memory_learned (teammate_id, category, value) WHERE teammate_id IS NOT NULL;
CREATE UNIQUE INDEX memory_learned_about_me_entry_idx
  ON memory_learned (workspace_id, category)
  WHERE teammate_id IS NULL AND status <> 'candidate';
CREATE UNIQUE INDEX memory_learned_spark_entry_idx
  ON memory_learned (teammate_id, category)
  WHERE teammate_id IS NOT NULL AND status <> 'candidate';
CREATE INDEX memory_learned_review_idx
  ON memory_learned (review_id) WHERE review_id IS NOT NULL;
CREATE INDEX memory_learned_operation_idx
  ON memory_learned (workspace_id, operation_id) WHERE operation_id IS NOT NULL;

CREATE TABLE memory_learned_evidence (
  learned_id uuid NOT NULL REFERENCES memory_learned (id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects (id) ON DELETE SET NULL,
  typed_at timestamptz NOT NULL,
  typed_day date NOT NULL,
  text_hash text NOT NULL,
  PRIMARY KEY (learned_id, message_id),
  UNIQUE (learned_id, text_hash, typed_day)
);

CREATE INDEX memory_learned_evidence_message_idx ON memory_learned_evidence (message_id);
CREATE INDEX memory_learned_evidence_project_idx
  ON memory_learned_evidence (project_id) WHERE project_id IS NOT NULL;
