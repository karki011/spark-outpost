ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_github_inbox_days_check;

ALTER TABLE profiles
  ADD CONSTRAINT profiles_github_inbox_days_check CHECK (github_inbox_days IN (7, 14, 30));
