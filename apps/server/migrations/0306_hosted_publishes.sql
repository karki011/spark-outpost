ALTER TABLE hosted_chat_owners
  ADD COLUMN publish text NOT NULL DEFAULT 'keep' CHECK (publish IN ('pull_request', 'keep'));

CREATE TABLE hosted_publishes (
  run_id uuid PRIMARY KEY REFERENCES runs (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('publishing', 'published', 'pushed', 'not_published')),
  branch text CHECK (char_length(branch) BETWEEN 1 AND 255),
  commit_sha text CHECK (commit_sha ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
  pull_number integer CHECK (pull_number > 0),
  pull_url text CHECK (char_length(pull_url) BETWEEN 1 AND 500),
  pull_state text CHECK (pull_state IN ('open', 'closed', 'merged')),
  line text NOT NULL DEFAULT '' CHECK (char_length(line) <= 500),
  outstanding boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hosted_publishes_conversation ON hosted_publishes (conversation_id, created_at);
