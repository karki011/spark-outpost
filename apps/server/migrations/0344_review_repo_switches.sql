ALTER TABLE github_review_settings
  DROP CONSTRAINT github_review_settings_level_needs_reviewer,
  ADD COLUMN auto_review boolean NOT NULL DEFAULT false;

INSERT INTO github_review_repos (workspace_id, repo_key, repo, level)
SELECT DISTINCT ON (p.workspace_id, lower(p.repo)) p.workspace_id, lower(p.repo), p.repo,
       s.default_level
FROM projects p
JOIN github_review_settings s ON s.workspace_id = p.workspace_id
WHERE p.repo IS NOT NULL AND s.default_level <> 'off' AND s.reviewer_kind IS NOT NULL
ORDER BY p.workspace_id, lower(p.repo), p.created_at
ON CONFLICT (workspace_id, repo_key) DO NOTHING;

DELETE FROM github_review_repos r
WHERE r.level = 'off'
   OR NOT EXISTS (
     SELECT 1 FROM github_review_settings s
     WHERE s.workspace_id = r.workspace_id AND s.reviewer_kind IS NOT NULL
   );

ALTER TABLE github_review_repos
  ADD COLUMN slot smallint CHECK (slot BETWEEN 0 AND 9);

WITH ranked AS (
  SELECT r.workspace_id, r.repo_key,
         row_number() OVER (
           PARTITION BY r.workspace_id
           ORDER BY (
             SELECT max(g.requested_at) FROM github_reviews g
             WHERE g.workspace_id = r.workspace_id AND g.pull_key LIKE r.repo_key || '#%'
           ) DESC NULLS LAST, r.updated_at DESC, r.repo_key
         ) AS place
  FROM github_review_repos r
)
UPDATE github_review_repos r SET slot = ranked.place - 1
FROM ranked
WHERE ranked.workspace_id = r.workspace_id AND ranked.repo_key = r.repo_key AND ranked.place <= 10;

UPDATE github_review_settings s SET auto_review = true
WHERE s.reviewer_kind IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM github_review_repos r
    WHERE r.workspace_id = s.workspace_id AND r.slot IS NOT NULL
  );

ALTER TABLE github_review_repos DROP COLUMN level;
CREATE UNIQUE INDEX github_review_repos_slot ON github_review_repos (workspace_id, slot);

ALTER TABLE github_review_settings
  DROP COLUMN default_level,
  ADD CONSTRAINT github_review_settings_auto_needs_reviewer
    CHECK (NOT auto_review OR reviewer_kind IS NOT NULL);
