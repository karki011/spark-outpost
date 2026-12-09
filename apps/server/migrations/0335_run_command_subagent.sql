ALTER TABLE run_commands
  ADD COLUMN subagent text CHECK (char_length(subagent) BETWEEN 1 AND 512);
