ALTER TABLE conversations
  ADD COLUMN run_chat boolean NOT NULL DEFAULT false;

UPDATE conversations c SET run_chat = true
WHERE c.kind = 'chat' AND c.session_type = 'chat' AND c.pinned_at IS NULL
  AND EXISTS (
    SELECT 1 FROM workflow_runs w JOIN runs r ON r.id = w.run_id
    WHERE w.conversation_id = c.id AND w.kind = 'run'
      AND w.source IN ('manual', 'schedule', 'catch_up', 'agent')
      AND r.user_message_id = (
        SELECT m.id FROM messages m WHERE m.conversation_id = c.id
        ORDER BY m.created_at, m.id LIMIT 1
      )
  );

CREATE INDEX workflow_runs_log_idx ON workflow_runs (workspace_id, started_at DESC, id)
  WHERE kind = 'run';
