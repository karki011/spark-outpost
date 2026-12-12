DROP TABLE github_repo_pins;

ALTER TABLE github_reviews DROP CONSTRAINT github_reviews_source_check;
ALTER TABLE github_reviews
  ADD CONSTRAINT github_reviews_source_check
    CHECK (source IN ('auto', 'manual', 'elsewhere', 'link')),
  ADD COLUMN pull_title text CHECK (char_length(pull_title) <= 500),
  ADD COLUMN pull_author text CHECK (char_length(pull_author) <= 100),
  ADD COLUMN pull_url text CHECK (char_length(pull_url) <= 2000);

ALTER TABLE github_review_posts
  ADD COLUMN inline_comments integer CHECK (inline_comments >= 0);
