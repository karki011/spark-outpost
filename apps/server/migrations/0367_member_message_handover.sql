ALTER TABLE member_messages
  ADD COLUMN IF NOT EXISTS handed_at timestamptz,
  ADD COLUMN IF NOT EXISTS handed_run_id uuid REFERENCES runs (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delay text;

ALTER TABLE member_messages DROP CONSTRAINT IF EXISTS member_messages_delay_check;
ALTER TABLE member_messages
  ADD CONSTRAINT member_messages_delay_check
  CHECK (delay IN ('held', 'unanswered', 'next_turn'));
