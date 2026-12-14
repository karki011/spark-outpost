ALTER TABLE profiles
  ADD COLUMN memory_history boolean NOT NULL DEFAULT false;

CREATE TABLE memory_previews (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE,
  history_range text NOT NULL CHECK (history_range IN ('30d', 'all')),
  include_archived boolean NOT NULL DEFAULT false,
  since timestamptz,
  status text NOT NULL CHECK (status IN ('running', 'stopped', 'finished')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK ((history_range = 'all') = (since IS NULL)),
  CHECK ((status = 'finished') = (finished_at IS NOT NULL)),
  CHECK ((status = 'finished') = (result IS NOT NULL))
);

CREATE TABLE memory_preview_candidates (
  id uuid PRIMARY KEY,
  preview_id uuid NOT NULL REFERENCES memory_previews (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  target_kind text NOT NULL CHECK (target_kind IN ('about_me', 'spark')),
  teammate_id uuid REFERENCES teammates (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 200 AND body = btrim(body)),
  body_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((target_kind = 'spark') = (teammate_id IS NOT NULL))
);

CREATE UNIQUE INDEX memory_preview_candidates_about_me_idx
  ON memory_preview_candidates (preview_id, body_key) WHERE teammate_id IS NULL;
CREATE UNIQUE INDEX memory_preview_candidates_spark_idx
  ON memory_preview_candidates (preview_id, teammate_id, body_key) WHERE teammate_id IS NOT NULL;
CREATE INDEX memory_preview_candidates_teammate_idx
  ON memory_preview_candidates (teammate_id) WHERE teammate_id IS NOT NULL;

CREATE TABLE memory_preview_evidence (
  preview_id uuid NOT NULL REFERENCES memory_previews (id) ON DELETE CASCADE,
  habit_id uuid NOT NULL REFERENCES chat_review_habits (id) ON DELETE CASCADE,
  candidate_id uuid REFERENCES memory_preview_candidates (id) ON DELETE CASCADE,
  dropped text CHECK (dropped IN ('secret', 'safety')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (preview_id, habit_id),
  CHECK ((candidate_id IS NULL) <> (dropped IS NULL))
);

CREATE INDEX memory_preview_evidence_candidate_idx
  ON memory_preview_evidence (candidate_id) WHERE candidate_id IS NOT NULL;
CREATE INDEX memory_preview_evidence_habit_idx ON memory_preview_evidence (habit_id);
