ALTER TABLE profiles ALTER COLUMN compact_idle_conversations SET DEFAULT true;
UPDATE profiles SET compact_idle_conversations = true;
