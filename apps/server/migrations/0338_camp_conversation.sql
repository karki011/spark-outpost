ALTER TABLE projects
  ADD COLUMN camp_conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL;

CREATE UNIQUE INDEX projects_camp_conversation ON projects (camp_conversation_id)
  WHERE camp_conversation_id IS NOT NULL;
