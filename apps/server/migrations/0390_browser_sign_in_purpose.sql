ALTER TABLE browser_sign_ins
  ADD COLUMN purpose text NOT NULL DEFAULT '' CHECK (length(purpose) <= 200);
