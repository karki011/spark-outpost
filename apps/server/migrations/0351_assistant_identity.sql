ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS assistant_name text
    CHECK (assistant_name IS NULL
      OR (length(assistant_name) BETWEEN 1 AND 40 AND assistant_name = btrim(assistant_name))),
  ADD COLUMN IF NOT EXISTS assistant_face_shape text,
  ADD COLUMN IF NOT EXISTS assistant_face_color text;

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_assistant_face_pair;
ALTER TABLE profiles
  ADD CONSTRAINT profiles_assistant_face_pair
  CHECK ((assistant_face_shape IS NULL) = (assistant_face_color IS NULL));

ALTER TABLE workflow_runs DROP CONSTRAINT IF EXISTS workflow_runs_source_check;
ALTER TABLE workflow_runs
  ADD CONSTRAINT workflow_runs_source_check
  CHECK (source IN (
    'manual', 'mention', 'schedule', 'catch_up', 'trigger', 'agent', 'assistant',
    'github_page', 'github_auto'
  ));
