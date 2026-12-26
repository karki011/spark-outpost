ALTER TABLE memory_suggestions
  DROP CONSTRAINT memory_suggestions_target_kind_check,
  DROP CONSTRAINT memory_suggestions_check,
  ADD CONSTRAINT memory_suggestions_target_kind_check
    CHECK (target_kind IN ('about_me', 'spark', 'camp')),
  ADD COLUMN origin text NOT NULL DEFAULT 'review' CHECK (origin IN ('review', 'agent')),
  ADD COLUMN project_id uuid,
  ADD COLUMN section text CHECK (section IN ('setup', 'never', 'know')),
  ADD COLUMN conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  ADD COLUMN read_outside boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT memory_suggestions_spark_check
    CHECK ((target_kind = 'spark') = (teammate_id IS NOT NULL)),
  ADD CONSTRAINT memory_suggestions_camp_check
    CHECK ((target_kind = 'camp') = (project_id IS NOT NULL)
      AND (project_id IS NULL) = (section IS NULL)),
  ADD CONSTRAINT memory_suggestions_agent_check
    CHECK (CASE WHEN origin = 'agent' THEN teammate_id IS NULL AND review_id IS NULL
      ELSE project_id IS NULL AND conversation_id IS NULL AND NOT read_outside END);

DROP INDEX memory_suggestions_open_about_me_idx;
CREATE UNIQUE INDEX memory_suggestions_open_about_me_idx
  ON memory_suggestions (workspace_id, body_key)
  WHERE status = 'open' AND teammate_id IS NULL AND origin = 'review';
CREATE UNIQUE INDEX memory_suggestions_open_agent_idx
  ON memory_suggestions (workspace_id, COALESCE(project_id, workspace_id), body_key)
  WHERE status = 'open' AND origin = 'agent';
CREATE INDEX memory_suggestions_project_idx
  ON memory_suggestions (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX memory_suggestions_conversation_idx
  ON memory_suggestions (conversation_id) WHERE conversation_id IS NOT NULL;

ALTER TABLE camp_memory_lines
  DROP CONSTRAINT camp_memory_lines_source_check,
  ADD CONSTRAINT camp_memory_lines_source_check
    CHECK (source IN ('chat', 'user', 'project', 'agent'));

ALTER TABLE memory_suppressions
  ADD COLUMN project_id uuid,
  ADD CONSTRAINT memory_suppressions_owner_check
    CHECK (project_id IS NULL OR teammate_id IS NULL);

DROP INDEX memory_suppressions_about_me_idx;
CREATE UNIQUE INDEX memory_suppressions_about_me_idx
  ON memory_suppressions (workspace_id, key_hash)
  WHERE teammate_id IS NULL AND project_id IS NULL;
CREATE UNIQUE INDEX memory_suppressions_camp_idx
  ON memory_suppressions (project_id, key_hash) WHERE project_id IS NOT NULL;

ALTER TABLE memory_suggestions ADD COLUMN removed_at timestamptz;
ALTER TABLE memory_suppressions ADD COLUMN removed_at timestamptz;
CREATE INDEX memory_suggestions_removed_idx
  ON memory_suggestions (removed_at) WHERE removed_at IS NOT NULL;
CREATE INDEX memory_suppressions_removed_idx
  ON memory_suppressions (removed_at) WHERE removed_at IS NOT NULL;

ALTER TABLE about_me_lines
  DROP CONSTRAINT about_me_lines_source_check,
  ADD CONSTRAINT about_me_lines_source_check CHECK (source IN ('chat', 'you', 'agent'));
