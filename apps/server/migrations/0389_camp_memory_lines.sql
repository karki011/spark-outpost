CREATE TABLE camp_memory_lines (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  section text NOT NULL DEFAULT 'know' CHECK (section IN ('setup', 'never', 'know')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 200 AND body = btrim(body)),
  body_key text NOT NULL,
  source text NOT NULL CHECK (source IN ('chat', 'user', 'project')),
  lesson_kind text CHECK (lesson_kind IN ('manager', 'test', 'lint', 'typecheck', 'build')),
  lesson_fingerprint text CHECK (lesson_fingerprint ~ '^[a-f0-9]{64}$'),
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  message_id uuid REFERENCES messages (id) ON DELETE SET NULL,
  position integer NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  UNIQUE (project_id, body_key),
  CHECK ((lesson_kind IS NULL) = (lesson_fingerprint IS NULL))
);

CREATE INDEX camp_memory_lines_project_idx ON camp_memory_lines (project_id, position);
CREATE INDEX camp_memory_lines_conversation_idx
  ON camp_memory_lines (conversation_id) WHERE conversation_id IS NOT NULL;
CREATE INDEX camp_memory_lines_message_idx
  ON camp_memory_lines (message_id) WHERE message_id IS NOT NULL;

CREATE INDEX camp_memory_lines_removed_idx
  ON camp_memory_lines (removed_at) WHERE removed_at IS NOT NULL;

DELETE FROM camp_lessons l USING projects p
WHERE p.id = l.project_id AND l.kept AND NOT p.camp_lessons_enabled;

ALTER TABLE projects DROP COLUMN camp_lessons_enabled, DROP COLUMN camp_lessons_revision;

ALTER TABLE memory_operations DROP CONSTRAINT memory_operations_target_kind_check;
ALTER TABLE memory_operations
  ADD CONSTRAINT memory_operations_target_kind_check
    CHECK (target_kind IN ('spark', 'about_me', 'camp')),
  ADD COLUMN project_id uuid REFERENCES projects (id) ON DELETE SET NULL,
  ADD COLUMN project_name text;

CREATE INDEX memory_operations_project_idx
  ON memory_operations (project_id) WHERE project_id IS NOT NULL;
