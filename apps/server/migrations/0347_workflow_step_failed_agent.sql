ALTER TABLE workflow_run_steps ADD COLUMN failed_agent jsonb
  CHECK (failed_agent IS NULL OR jsonb_typeof(failed_agent) = 'object');
