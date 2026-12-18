DELETE FROM attention_marks WHERE key LIKE 'slack-mention:%';

DELETE FROM attention_marks m
USING approvals a
WHERE m.key = 'approval:' || a.id
  AND a.payload->'sparkAction'->>'action' = 'post_slack';

UPDATE runs r SET status = 'cancelled', finished_at = now()
WHERE r.status = 'awaiting_approval'
  AND EXISTS (
    SELECT 1 FROM approvals a
    WHERE a.run_id = r.id AND a.status = 'pending'
      AND a.payload->'sparkAction'->>'action' = 'post_slack'
  )
  AND NOT EXISTS (
    SELECT 1 FROM approvals a
    WHERE a.run_id = r.id AND a.status = 'pending'
      AND a.payload->'sparkAction'->>'action' IS DISTINCT FROM 'post_slack'
  );

DELETE FROM approvals a WHERE a.payload->'sparkAction'->>'action' = 'post_slack';

DROP TABLE IF EXISTS
  slack_mentions,
  slack_direct_chats,
  slack_direct_conversations,
  slack_context_items,
  slack_chat_threads,
  slack_events,
  slack_deliveries,
  slack_channels,
  slack_connections;
