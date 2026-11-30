ALTER TABLE workflow_runs ADD COLUMN assignments jsonb NOT NULL DEFAULT '[]'::jsonb;
