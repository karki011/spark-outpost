ALTER TABLE projects
  ADD COLUMN repo_host text CHECK (char_length(repo_host) BETWEEN 1 AND 255),
  ADD COLUMN repo text CHECK (char_length(repo) BETWEEN 3 AND 201),
  ADD COLUMN repo_key text,
  ADD COLUMN repo_remote_key text CHECK (repo_remote_key = lower(repo_remote_key)),
  ADD COLUMN repo_id bigint CHECK (repo_id > 0),
  ADD COLUMN repo_checked_at timestamptz,
  ADD CONSTRAINT projects_repo_key_shape CHECK (
    (repo_host IS NULL AND repo IS NULL AND repo_key IS NULL AND repo_remote_key IS NULL
      AND repo_id IS NULL)
    OR (repo_host IS NOT NULL AND repo IS NOT NULL AND repo_remote_key IS NOT NULL
      AND repo_key = lower(repo_host || '/' || repo))
  );

CREATE INDEX projects_repo_key_idx ON projects (workspace_id, repo_key) WHERE repo_key IS NOT NULL;

ALTER TABLE github_reviews
  ADD COLUMN folder_note text CHECK (char_length(folder_note) <= 1000),
  ADD COLUMN pull_host text CHECK (char_length(pull_host) BETWEEN 1 AND 255),
  ADD COLUMN pull_repo_id bigint CHECK (pull_repo_id > 0);
