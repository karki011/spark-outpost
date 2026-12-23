ALTER TABLE chat_queue ADD COLUMN after_stop_of uuid REFERENCES runs (id) ON DELETE SET NULL;
ALTER TABLE chat_queue ADD COLUMN paused_by_stop boolean NOT NULL DEFAULT false;
