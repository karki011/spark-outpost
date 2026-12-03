CREATE TABLE hosted_spark_connections (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  origin text NOT NULL CHECK (char_length(origin) BETWEEN 8 AND 300),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  email text CHECK (char_length(email) BETWEEN 3 AND 320),
  role text CHECK (role IN ('admin', 'member')),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'connected', 'signed-out', 'unreachable')),
  status_message text CHECK (char_length(status_message) <= 300),
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, origin)
);

CREATE TABLE cloud_chats (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  connection_id uuid REFERENCES hosted_spark_connections (id) ON DELETE SET NULL,
  spark_name text NOT NULL CHECK (char_length(spark_name) BETWEEN 1 AND 60),
  spark_origin text NOT NULL CHECK (char_length(spark_origin) BETWEEN 8 AND 300),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  renamed boolean NOT NULL DEFAULT false,
  project_id uuid REFERENCES projects (id) ON DELETE SET NULL,
  repository_id text CHECK (char_length(repository_id) BETWEEN 1 AND 300),
  last_status text CHECK (char_length(last_status) <= 40),
  last_working boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE INDEX cloud_chats_workspace ON cloud_chats (workspace_id, archived_at, updated_at DESC);
