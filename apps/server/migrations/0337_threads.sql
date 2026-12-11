ALTER TABLE sub_chats RENAME TO threads;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_pkey TO threads_pkey;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_conversation_id_fkey TO threads_conversation_id_fkey;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_parent_conversation_id_fkey TO threads_parent_conversation_id_fkey;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_stacked_on_fkey TO threads_stacked_on_fkey;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_approval_id_fkey TO threads_approval_id_fkey;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_not_own_parent TO threads_not_own_parent;
ALTER TABLE threads RENAME CONSTRAINT sub_chats_not_own_stack TO threads_not_own_stack;
ALTER INDEX sub_chats_parent RENAME TO threads_parent;

UPDATE approvals
SET payload = jsonb_set(
  payload,
  '{sparkAction}',
  ((payload->'sparkAction') - 'subChat' - 'action')
    || jsonb_build_object('action', 'start_threads')
)
WHERE payload->'sparkAction'->>'action' = 'start_sub_chats';

UPDATE approvals
SET payload = jsonb_set(
  payload,
  '{sparkAction}',
  ((payload->'sparkAction') - 'subChat' - 'action')
    || jsonb_build_object('action', 'stop_thread', 'thread', payload->'sparkAction'->'subChat')
)
WHERE payload->'sparkAction'->>'action' = 'stop_sub_chat';

DROP INDEX IF EXISTS run_events_sub_chats_started_idx;

UPDATE run_events
SET payload = jsonb_set(
  jsonb_set(payload, '{activityType}', '"threads_started"'),
  '{content}',
  ((payload->'content') - 'subChats') || jsonb_build_object('threads', payload->'content'->'subChats')
)
WHERE type = 'ACTIVITY_SNAPSHOT' AND payload->>'activityType' = 'sub_chats_started';

CREATE INDEX IF NOT EXISTS run_events_threads_started_idx ON run_events (run_id, seq)
  WHERE type = 'ACTIVITY_SNAPSHOT' AND payload->>'activityType' = 'threads_started';
