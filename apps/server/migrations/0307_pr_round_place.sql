ALTER TABLE pr_watches
  ADD COLUMN work_path text CHECK (char_length(work_path) BETWEEN 1 AND 4096),
  ADD COLUMN work_root text CHECK (char_length(work_root) BETWEEN 1 AND 4096),
  ADD COLUMN work_main text CHECK (char_length(work_main) BETWEEN 1 AND 4096);
CREATE INDEX pr_watches_work_path ON pr_watches (work_path) WHERE work_path IS NOT NULL;
