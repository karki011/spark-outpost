ALTER TABLE runs ADD COLUMN voice_pilot boolean NOT NULL DEFAULT false
  CHECK (NOT voice_pilot OR
    (source IS NOT DISTINCT FROM 'voice' AND parent_run_id IS NULL AND remote_device_id IS NULL));
