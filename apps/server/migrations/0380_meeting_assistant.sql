CREATE TABLE meeting_assistant_answers (
  meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
  request_id text NOT NULL,
  question text NOT NULL,
  answer text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (meeting_id, request_id)
);

CREATE INDEX meeting_assistant_recent ON meeting_assistant_answers (meeting_id, created_at DESC);
