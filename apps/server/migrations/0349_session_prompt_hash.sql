ALTER TABLE provider_sessions
  ADD COLUMN prompt_hash text CHECK (char_length(prompt_hash) = 64);
