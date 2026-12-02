CREATE TABLE background_task_outputs (
  run_id uuid NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  task_id text NOT NULL CHECK (char_length(task_id) BETWEEN 1 AND 200),
  path text NOT NULL,
  PRIMARY KEY (run_id, task_id)
);

ALTER TABLE runs ADD COLUMN stop_task_ids text[] NOT NULL DEFAULT '{}';

DROP TRIGGER IF EXISTS runs_signalled ON runs;

CREATE TRIGGER runs_signalled AFTER UPDATE OF cancel_requested_at, requested_mode, stop_task_ids
  ON runs
  FOR EACH ROW WHEN (
    NEW.cancel_requested_at IS DISTINCT FROM OLD.cancel_requested_at
    OR NEW.requested_mode IS DISTINCT FROM OLD.requested_mode
    OR NEW.stop_task_ids IS DISTINCT FROM OLD.stop_task_ids
  )
  EXECUTE FUNCTION run_signalled();
