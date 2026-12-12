ALTER TABLE conversations
  ADD COLUMN camp_offer_dismissed_run_id uuid REFERENCES runs (id) ON DELETE SET NULL;

CREATE TABLE camp_moves (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  run_id uuid REFERENCES runs (id) ON DELETE SET NULL,
  from_name text,
  to_name text,
  pinned_by_move boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX camp_moves_conversation ON camp_moves (conversation_id, created_at DESC);
