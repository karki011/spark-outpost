ALTER TABLE teammates
  ADD COLUMN section text CHECK (section IS NULL OR char_length(section) BETWEEN 1 AND 40);
