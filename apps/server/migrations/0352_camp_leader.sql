ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS camp_leader_teammate_id uuid REFERENCES teammates (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS projects_camp_leader
  ON projects (camp_leader_teammate_id) WHERE camp_leader_teammate_id IS NOT NULL;

ALTER TABLE chat_notes DROP CONSTRAINT IF EXISTS chat_notes_kind_check;
ALTER TABLE chat_notes
  ADD CONSTRAINT chat_notes_kind_check
  CHECK (kind IN ('spark_settings', 'camp_leader', 'camp_leader_cleared', 'camp_leader_deleted'));
