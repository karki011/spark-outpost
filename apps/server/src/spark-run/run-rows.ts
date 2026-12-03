import { LISTED_CHAT } from '../persistence/conversation-search.ts';
import {
  CHAT_KEPT_CHANGES,
  CHAT_PULL_STATE,
  CHAT_TASK_QUEUED,
} from '../persistence/sub-chat-facts.ts';

const TERMINAL_WAITING = `EXISTS (
    SELECT 1 FROM native_terminal_sessions waiting_terminal
    WHERE waiting_terminal.conversation_id = c.id
      AND waiting_terminal.state IN ('waiting_for_permission', 'waiting_for_input')
      AND waiting_terminal.waiting_since IS NOT NULL
  )`;

const LATEST_RUN = `LEFT JOIN LATERAL (
    SELECT lr.id, lr.created_at FROM runs lr
    WHERE lr.conversation_id = c.id AND lr.parent_run_id IS NULL
    ORDER BY lr.created_at DESC, lr.id DESC LIMIT 1
  ) latest ON true`;

const USER_TAGS = `COALESCE((
      SELECT jsonb_agg(jsonb_build_object('key', t.key, 'value', t.value) ORDER BY t.key)
      FROM conversation_tags t WHERE t.conversation_id = c.id
    ), '[]'::jsonb)`;

const RUN_AND_CHILDREN = `(SELECT r.id UNION ALL
    SELECT child.id FROM runs child WHERE child.parent_run_id = r.id)`;

const ASKED_CARD = `a.run_id IN ${RUN_AND_CHILDREN}
    AND (a.status = 'pending' OR a.decided_by IN ('user', 'timeout')
      OR (a.status = 'expired' AND a.decided_by IN ('stop', 'recovery')))`;

const RUN_SPEND = `LEFT JOIN LATERAL (
    SELECT sum(u.input_tokens)::float8 AS input_tokens,
      sum(u.output_tokens)::float8 AS output_tokens,
      sum(u.cached_read_tokens)::float8 AS cached_read_tokens,
      sum(u.cached_write_tokens)::float8 AS cached_write_tokens,
      sum(u.thought_tokens)::float8 AS thought_tokens,
      sum(u.total_tokens)::float8 AS total_tokens,
      sum(u.subagent_tokens)::text AS subagent_tokens,
      sum(u.cost_usd)::float8 AS cost_usd,
      CASE WHEN bool_or(u.cost_source = 'estimated') THEN 'estimated'
           WHEN bool_or(u.cost_source = 'reported') THEN 'reported' END AS cost_source,
      sum(u.tool_call_count)::int AS tool_call_count
    FROM runs u WHERE u.id = r.id OR u.parent_run_id = r.id
  ) spend ON true`;

export const RUN_COLUMNS = `r.id, r.conversation_id, c.title AS chat_title,
    c.archived_at IS NOT NULL AS chat_archived, c.session_type = 'terminal' AS terminal,
    r.status, r.error, r.source, r.provider,
    COALESCE(r.used_model, r.model) AS model, COALESCE(r.used_effort, r.effort) AS effort,
    r.created_at, r.started_at, r.finished_at,
    ARRAY(
      SELECT cp.project_id::text FROM conversation_projects cp
      WHERE cp.conversation_id = c.id ORDER BY cp.position, cp.created_at
    ) AS project_ids,
    (SELECT wt.branch FROM chat_worktrees wt
     WHERE wt.conversation_id = c.id AND wt.removed_at IS NULL
     ORDER BY wt.created_at LIMIT 1) AS branch,
    wi.id AS work_item_id,
    latest.id = r.id AS latest,
    card.id IS NOT NULL OR (latest.id = r.id AND ${TERMINAL_WAITING}) AS needs_input,
    card.id AS card_id, card.kind AS card_kind, card.title AS card_title,
    pull.url AS pull_url, pull.number AS pull_number, pull.pr_state AS pull_state,
    CASE WHEN latest.id = r.id THEN ${CHAT_PULL_STATE} END AS chat_pull_state,
    latest.id = r.id AND ${CHAT_KEPT_CHANGES} AS chat_kept_changes,
    floor(EXTRACT(EPOCH FROM (
      COALESCE(r.started_at, r.finished_at, now()) - r.created_at)) * 1000)::bigint AS queued_ms,
    CASE WHEN r.started_at IS NOT NULL THEN floor(EXTRACT(EPOCH FROM (
      COALESCE(r.finished_at, now()) - r.started_at)) * 1000)::bigint END AS working_ms,
    spend.input_tokens, spend.output_tokens, spend.cached_read_tokens,
    spend.cached_write_tokens, spend.thought_tokens, spend.total_tokens, spend.subagent_tokens,
    spend.cost_usd, spend.cost_source, spend.tool_call_count,
    (SELECT count(*) FROM approvals a WHERE ${ASKED_CARD})::int AS cards_asked,
    (SELECT COALESCE(sum(floor(EXTRACT(EPOCH FROM (
       COALESCE(a.decided_at, now()) - a.created_at)) * 1000)), 0)
     FROM approvals a WHERE ${ASKED_CARD})::bigint AS card_wait_ms,
    (SELECT jsonb_array_length(o.kept->'files') FROM task_outcomes o
     WHERE o.run_id = r.id AND jsonb_typeof(o.kept->'files') = 'array') AS files_changed,
    EXISTS (SELECT 1 FROM pr_watches opened WHERE opened.opened_run_id = r.id)
      AS opened_pull_request,
    ${USER_TAGS} AS user_tags`;

export const RUN_FROM = `FROM runs r
  JOIN conversations c ON c.id = r.conversation_id
  LEFT JOIN work_items wi ON wi.conversation_id = c.id
  ${LATEST_RUN}
  LEFT JOIN LATERAL (
    SELECT a.id, a.kind, a.title FROM approvals a
    WHERE a.run_id IN ${RUN_AND_CHILDREN} AND a.status = 'pending'
    ORDER BY a.created_at, a.id LIMIT 1
  ) card ON true
  LEFT JOIN LATERAL (
    SELECT p.url, p.number, p.pr_state FROM (
      SELECT w.url, w.number, w.pr_state, w.created_at, w.id::text AS id FROM pr_watches w
      WHERE w.conversation_id = c.id
      UNION ALL
      SELECT h.pull_url, h.pull_number, h.pull_state, h.updated_at, h.run_id::text
      FROM hosted_publishes h
      WHERE h.conversation_id = c.id AND h.pull_number IS NOT NULL
    ) p ORDER BY p.created_at DESC, p.id DESC LIMIT 1
  ) pull ON true
  ${RUN_SPEND}`;

export const LISTED_RUN = `${LISTED_CHAT} AND r.parent_run_id IS NULL`;

export const CHAT_COLUMNS = `c.id AS chat_id, c.title AS chat_title,
    c.archived_at IS NOT NULL AS chat_archived,
    latest.id AS latest_run_id,
    CASE WHEN sc.conversation_id IS NOT NULL THEN sc.started_at IS NOT NULL END AS sub_chat_started,
    ${CHAT_TASK_QUEUED} AS task_queued, ${TERMINAL_WAITING} AS terminal_waiting,
    ${CHAT_PULL_STATE} AS pull_state, ${CHAT_KEPT_CHANGES} AS kept_changes,
    ${USER_TAGS} AS user_tags`;

export const CHAT_FROM = `FROM conversations c
  LEFT JOIN sub_chats sc ON sc.conversation_id = c.id
  ${LATEST_RUN}`;
