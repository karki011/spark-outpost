ALTER TABLE projects ADD COLUMN camp_lessons_enabled boolean NOT NULL DEFAULT false, ADD COLUMN camp_lessons_revision uuid NOT NULL DEFAULT gen_random_uuid();

CREATE TABLE camp_lessons (
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('manager','test','lint','typecheck','build')),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  kept boolean NOT NULL,
  PRIMARY KEY (project_id, kind)
);
