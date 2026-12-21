ALTER TABLE memory_operations DROP CONSTRAINT memory_operations_outcome_check;
ALTER TABLE memory_operations ADD CONSTRAINT memory_operations_outcome_check CHECK (outcome IN (
  'added', 'updated', 'duplicate', 'full', 'secret', 'forgotten', 'target_mismatch', 'invalid'
));

ALTER TABLE memory_suggestions
  ADD COLUMN replaced_line_id uuid,
  ADD COLUMN replaced_body text,
  ADD CONSTRAINT memory_suggestions_replaced_check
    CHECK ((replaced_line_id IS NULL) = (replaced_body IS NULL));
