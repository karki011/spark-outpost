ALTER TABLE remote_access_settings ALTER COLUMN can_artifacts SET DEFAULT true;
ALTER TABLE remote_access_settings ALTER COLUMN can_artifact_share SET DEFAULT true;
UPDATE remote_access_settings SET can_artifacts = true, can_artifact_share = true;
