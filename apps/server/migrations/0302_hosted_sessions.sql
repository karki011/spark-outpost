CREATE TABLE hosted_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES hosted_users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX hosted_sessions_user ON hosted_sessions (user_id);
CREATE INDEX hosted_sessions_expiry ON hosted_sessions (expires_at);
