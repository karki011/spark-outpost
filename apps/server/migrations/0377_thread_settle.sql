ALTER TABLE threads ADD COLUMN settled_at timestamptz;
ALTER TABLE threads ADD COLUMN settled_by text CHECK (settled_by IN ('user', 'agent'));
ALTER TABLE threads ADD COLUMN settle_reason text;
ALTER TABLE threads ADD COLUMN settle_approval_id uuid REFERENCES approvals (id) ON DELETE SET NULL;
ALTER TABLE threads ADD CONSTRAINT threads_settled_by_someone
  CHECK ((settled_at IS NULL) = (settled_by IS NULL));

CREATE INDEX threads_settled ON threads (conversation_id) WHERE settled_at IS NOT NULL;
