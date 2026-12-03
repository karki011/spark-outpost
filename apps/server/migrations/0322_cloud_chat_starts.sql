ALTER TABLE cloud_chats
  ADD COLUMN start_state text NOT NULL DEFAULT 'started'
    CHECK (start_state IN ('starting', 'started', 'failed')),
  ADD COLUMN start_message_id uuid,
  ADD COLUMN start_task text CHECK (char_length(start_task) BETWEEN 1 AND 20000),
  ADD COLUMN start_error text CHECK (char_length(start_error) <= 300),
  ADD COLUMN start_sent_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE cloud_chats ALTER COLUMN start_state SET DEFAULT 'starting';
