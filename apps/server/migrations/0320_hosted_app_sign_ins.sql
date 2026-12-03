CREATE TABLE hosted_app_requests (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  request_hash text NOT NULL UNIQUE CHECK (char_length(request_hash) = 64),
  redirect_uri text NOT NULL CHECK (char_length(redirect_uri) BETWEEN 1 AND 100),
  state text NOT NULL CHECK (char_length(state) BETWEEN 16 AND 128),
  code_challenge text NOT NULL CHECK (char_length(code_challenge) = 43),
  device text NOT NULL CHECK (char_length(device) BETWEEN 1 AND 60),
  expires_at timestamptz NOT NULL,
  user_id uuid REFERENCES hosted_users (id) ON DELETE CASCADE,
  code_hash text UNIQUE CHECK (char_length(code_hash) = 64),
  code_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hosted_app_requests_expiry ON hosted_app_requests (expires_at);

CREATE TABLE hosted_app_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES hosted_users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  device text NOT NULL CHECK (char_length(device) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX hosted_app_tokens_user ON hosted_app_tokens (user_id);
CREATE INDEX hosted_app_tokens_expiry ON hosted_app_tokens (expires_at);
