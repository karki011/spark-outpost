CREATE TABLE run_root_snapshots (
  run_id uuid NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  position integer NOT NULL,
  root text NOT NULL,
  project_id uuid REFERENCES projects (id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('git', 'files')),
  ref text,
  end_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, root),
  UNIQUE (run_id, position)
);

ALTER TABLE run_file_reverts ADD COLUMN root_position integer NOT NULL DEFAULT 0;
ALTER TABLE run_file_reverts DROP CONSTRAINT run_file_reverts_pkey;
ALTER TABLE run_file_reverts ADD PRIMARY KEY (run_id, root_position, path);
