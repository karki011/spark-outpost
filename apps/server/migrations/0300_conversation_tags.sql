CREATE TABLE conversation_tags (
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_-]{0,31}$'),
  value text NOT NULL CHECK (char_length(value) BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, key)
);
CREATE INDEX conversation_tags_pair ON conversation_tags (key, value);
