ALTER TABLE cloud_chats ADD COLUMN start_attempt integer NOT NULL DEFAULT 1 CHECK (start_attempt >= 1);
