CREATE INDEX IF NOT EXISTS conversations_chat_list_idx
  ON conversations (workspace_id, pinned_at DESC NULLS LAST, updated_at DESC, id DESC)
  WHERE kind = 'chat';
