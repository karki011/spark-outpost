ALTER TABLE provider_capabilities
  ADD COLUMN model_facts jsonb NOT NULL DEFAULT '{}'::jsonb;
