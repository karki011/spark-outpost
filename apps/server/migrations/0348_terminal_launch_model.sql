ALTER TABLE native_terminal_sessions
  ADD COLUMN launch_model text CHECK (char_length(launch_model) BETWEEN 1 AND 200),
  ADD COLUMN launched_at timestamptz;
