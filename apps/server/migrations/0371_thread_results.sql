ALTER TABLE chat_asks ADD COLUMN stated_result jsonb;
ALTER TABLE chat_asks ADD COLUMN result_nudges smallint NOT NULL DEFAULT 0;
