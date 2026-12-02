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

CREATE TABLE hosted_sign_ins (
  state_hash text PRIMARY KEY CHECK (char_length(state_hash) = 64),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  nonce text NOT NULL CHECK (char_length(nonce) = 43),
  code_verifier text NOT NULL CHECK (char_length(code_verifier) = 43),
  expires_at timestamptz NOT NULL
);
CREATE INDEX hosted_sign_ins_expiry ON hosted_sign_ins (expires_at);
