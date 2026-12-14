ALTER TABLE conversations
  ADD COLUMN spark_deleted_at timestamptz;

CREATE FUNCTION mark_spark_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE conversations c SET spark_deleted_at = now()
  WHERE c.teammate_id = OLD.id
    OR EXISTS (
      SELECT 1 FROM runs r WHERE r.conversation_id = c.id AND r.acting_teammate_id = OLD.id);
  RETURN OLD;
END $$;

CREATE TRIGGER teammates_mark_spark_deleted BEFORE DELETE ON teammates
  FOR EACH ROW EXECUTE FUNCTION mark_spark_deleted();
