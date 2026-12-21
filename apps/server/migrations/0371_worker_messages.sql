CREATE TABLE worker_messages (
  id uuid PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  child_id text NOT NULL,
  body text,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  accepted boolean
);
CREATE INDEX worker_messages_run ON worker_messages(run_id) WHERE claimed_at IS NULL;
CREATE UNIQUE INDEX worker_messages_pending ON worker_messages(run_id, child_id) WHERE accepted IS NULL;
