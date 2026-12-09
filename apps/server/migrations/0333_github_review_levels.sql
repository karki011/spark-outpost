ALTER TABLE github_review_settings
  ADD COLUMN default_level text NOT NULL DEFAULT 'off'
    CHECK (default_level IN ('off', 'review', 'comment', 'approve'));

UPDATE github_review_settings SET default_level = CASE
  WHEN reviewer_kind IS NULL OR NOT auto_review THEN 'off'
  WHEN may_approve THEN 'approve'
  WHEN may_post THEN 'comment'
  ELSE 'review'
END;

ALTER TABLE github_review_settings
  DROP COLUMN auto_review,
  DROP COLUMN may_post,
  DROP COLUMN may_approve;

ALTER TABLE github_review_settings
  ADD CONSTRAINT github_review_settings_level_needs_reviewer
    CHECK (default_level = 'off' OR reviewer_kind IS NOT NULL);

CREATE TABLE github_review_repos (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  repo_key text NOT NULL CHECK (repo_key = lower(repo)),
  repo text NOT NULL CHECK (length(repo) <= 201),
  level text NOT NULL CHECK (level IN ('off', 'review', 'comment', 'approve')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, repo_key)
);
