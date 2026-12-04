ALTER TABLE run_commands
  ADD COLUMN folder text CHECK (char_length(folder) BETWEEN 1 AND 4096);
