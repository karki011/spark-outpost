ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS check_recipe text NOT NULL DEFAULT ''
  CHECK (char_length(check_recipe) <= 2000);
