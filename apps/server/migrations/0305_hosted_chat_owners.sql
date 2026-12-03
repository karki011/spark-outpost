CREATE TABLE hosted_chat_owners (
  conversation_id uuid PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES hosted_users (id) ON DELETE CASCADE,
  repository text CHECK (char_length(repository) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hosted_chat_owners_user ON hosted_chat_owners (user_id);

ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_source_check;
ALTER TABLE runs
  ADD CONSTRAINT runs_source_check
  CHECK (source IN (
    'ui', 'e2e', 'bench', 'digest', 'ticket', 'pr_follow_up', 'queue', 'slack',
    'agent_cycle', 'spark_rule', 'voice', 'assistant', 'pages', 'workflow', 'chat', 'hosted'
  ));
