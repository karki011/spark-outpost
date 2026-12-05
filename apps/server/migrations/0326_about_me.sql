ALTER TABLE assistant_facts RENAME TO about_me_lines;
ALTER INDEX IF EXISTS assistant_facts_message_idx RENAME TO about_me_lines_message_idx;
ALTER INDEX IF EXISTS assistant_facts_pkey RENAME TO about_me_lines_pkey;
ALTER INDEX IF EXISTS assistant_facts_workspace_id_text_key
  RENAME TO about_me_lines_workspace_id_text_key;

ALTER TABLE about_me_lines
  ADD COLUMN source text NOT NULL DEFAULT 'chat' CHECK (source IN ('chat', 'you')),
  ADD COLUMN conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

UPDATE about_me_lines SET updated_at = created_at;

UPDATE about_me_lines l
SET conversation_id = m.conversation_id
FROM messages m
WHERE m.id = l.message_id;

CREATE INDEX about_me_lines_conversation_idx ON about_me_lines (conversation_id)
  WHERE conversation_id IS NOT NULL;

CREATE TABLE about_me_forgotten (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  text_key text NOT NULL,
  forgotten_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, text_key)
);
