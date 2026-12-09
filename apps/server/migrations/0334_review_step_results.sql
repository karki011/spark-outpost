ALTER TABLE workflow_run_steps
  ADD COLUMN outcome text CHECK (outcome IN ('done', 'partial', 'blocked')),
  ADD COLUMN not_checked jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(not_checked) = 'array'),
  ADD COLUMN refused jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(refused) = 'array');
