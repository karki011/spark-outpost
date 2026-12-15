ALTER TABLE workflow_runs
  ADD COLUMN launch_project text,
  ADD COLUMN launch_branch text;

CREATE INDEX workflow_runs_history ON workflow_runs (workspace_id, started_at DESC, id DESC);
CREATE INDEX workflow_steps_by_spark ON workflow_run_steps (spark_id, workflow_run_id);
