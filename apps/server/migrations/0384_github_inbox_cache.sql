CREATE TABLE github_inbox_cache (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  scope text NOT NULL,
  snapshot jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION github_review_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('changes', '{"kind":"github_inbox","conversationId":null,"runId":null}');
  RETURN NULL;
END;
$$;

CREATE TRIGGER github_review_updates AFTER INSERT OR UPDATE OF state, body, stop_requested_at, head_sha OR DELETE ON github_reviews
FOR EACH ROW EXECUTE FUNCTION github_review_changed();
