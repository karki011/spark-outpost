ALTER TABLE pr_watches ADD COLUMN check_in jsonb;
CREATE INDEX pr_check_due ON pr_watches(workspace_id) WHERE check_in IS NOT NULL;
CREATE TABLE pr_check_results (
 id uuid PRIMARY KEY,
 watch_id uuid NOT NULL REFERENCES pr_watches(id) ON DELETE CASCADE,
 conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 message text NOT NULL,
 at timestamptz NOT NULL,
 late boolean NOT NULL,
 quiet boolean NOT NULL,
 lookout boolean NOT NULL
);
CREATE INDEX pr_check_history ON pr_check_results(conversation_id, watch_id, at DESC);
