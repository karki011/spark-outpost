ALTER TABLE provider_plan_limits ADD COLUMN sample_used double precision,
  ADD COLUMN sample_at timestamptz;
ALTER TABLE conversations ADD COLUMN usage_handoff_from text
  CHECK (usage_handoff_from IN ('claude','codex'));
CREATE TABLE usage_checkpoints (
  run_id uuid PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('pace','near','exhausted')),
  through_seq integer NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  resume_at timestamptz
);
CREATE INDEX usage_resume_due ON usage_checkpoints(resume_at) WHERE resume_at IS NOT NULL;
