ALTER TABLE runs
  ADD COLUMN usage_waits integer NOT NULL DEFAULT 0,
  ADD COLUMN usage_wait_until timestamptz,
  ADD COLUMN usage_wait_resume boolean NOT NULL DEFAULT false,
  ADD COLUMN usage_wait_prompt text;
