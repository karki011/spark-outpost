import {
  MEMORY_PREVIEW_EVIDENCE_MAX,
  MEMORY_PREVIEW_EXAMPLES,
  MEMORY_PREVIEW_QUOTE_MAX_LENGTH,
  memoryLineKey,
  memoryLineProblem,
  memoryLineText,
  type MemoryPreviewCandidate,
  type MemoryPreviewEvidence,
} from '@spark-outpost/contracts';
import { redactText } from '../../audit/redact.ts';
import { ellipsize, oneLine } from '../../digest/text.ts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { PREVIEW_CHATS, scopeParams } from '../../persistence/memory-preview-chats.ts';
import type { StoredPreview } from '../../persistence/memory-preview.ts';
import { loosensSafety } from '../../suggestions/loosens.ts';
import { looksSecret } from '../line-text.ts';

interface NewHabit {
  id: string;
  text: string;
  teammate_id: string | null;
}

async function unseenHabits(client: Queryable, preview: StoredPreview): Promise<NewHabit[]> {
  const { rows } = await client.query<NewHabit>(
    `${PREVIEW_CHATS}
     SELECT k.id, k.text, x.teammate_id
     FROM chats x
     JOIN chat_review_habits k ON k.conversation_id = x.id
     JOIN messages m ON m.id = k.message_id
     WHERE (x.reason IS NULL OR x.reason = 'working')
       AND ($2::timestamptz IS NULL OR m.created_at >= $2)
       AND (x.teammate_id IS NOT NULL OR x.spark_deleted_at IS NULL
         OR m.created_at > x.spark_deleted_at)
       AND NOT EXISTS (
         SELECT 1 FROM memory_preview_evidence e WHERE e.preview_id = $4 AND e.habit_id = k.id)
       AND NOT EXISTS (
         SELECT 1 FROM runs r JOIN memory_operations o ON o.run_id = r.id
         WHERE r.user_message_id = m.id)
     ORDER BY k.created_at, k.id`,
    [...scopeParams(preview), preview.id],
  );
  return rows;
}

function droppedFor(text: string): 'secret' | 'safety' | null {
  if (looksSecret(text)) return 'secret';
  return loosensSafety(text) ? 'safety' : null;
}

async function candidateFor(
  client: Queryable,
  preview: StoredPreview,
  sparkId: string | null,
  body: string,
): Promise<string> {
  const key = memoryLineKey(body);
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM memory_preview_candidates
     WHERE preview_id = $1 AND body_key = $2 AND teammate_id IS NOT DISTINCT FROM $3`,
    [preview.id, key, sparkId],
  );
  if (rows[0]) return rows[0].id;
  const id = newId();
  await client.query(
    `INSERT INTO memory_preview_candidates (id, preview_id, workspace_id, target_kind, teammate_id,
       body, body_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, preview.id, preview.workspaceId, sparkId ? 'spark' : 'about_me', sparkId, body, key],
  );
  return id;
}

async function evidenceCount(client: Queryable, candidateId: string): Promise<number> {
  const { rows } = await client.query<{ pointers: number }>(
    'SELECT count(*)::int AS pointers FROM memory_preview_evidence WHERE candidate_id = $1',
    [candidateId],
  );
  return rows[0]?.pointers ?? 0;
}

async function keepHabit(client: Queryable, preview: StoredPreview, habit: NewHabit) {
  const dropped = droppedFor(habit.text);
  if (dropped) {
    await client.query(
      `INSERT INTO memory_preview_evidence (preview_id, habit_id, dropped) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [preview.id, habit.id, dropped],
    );
    return;
  }
  const body = memoryLineText(habit.text);
  if (memoryLineProblem(body)) return;
  const candidateId = await candidateFor(client, preview, habit.teammate_id, body);
  if ((await evidenceCount(client, candidateId)) >= MEMORY_PREVIEW_EVIDENCE_MAX) return;
  await client.query(
    `INSERT INTO memory_preview_evidence (preview_id, habit_id, candidate_id) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [preview.id, habit.id, candidateId],
  );
}

export async function derivePreviewCandidates(db: Db, preview: StoredPreview): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `memory-preview:${preview.workspaceId}`,
    ]);
    const { rowCount } = await client.query('SELECT 1 FROM memory_previews WHERE id = $1', [
      preview.id,
    ]);
    if (rowCount !== 1) return;
    for (const habit of await unseenHabits(client, preview)) {
      await keepHabit(client, preview, habit);
    }
    await client.query(
      `DELETE FROM memory_preview_candidates c
       WHERE c.preview_id = $1
         AND NOT EXISTS (SELECT 1 FROM memory_preview_evidence e WHERE e.candidate_id = c.id)`,
      [preview.id],
    );
  });
}

export interface PreviewCandidates {
  count: number;
  examples: MemoryPreviewCandidate[];
  dropped: { secret: number; safety: number };
}

interface CandidateRow {
  id: string;
  body: string;
  teammate_id: string | null;
  teammate_name: string | null;
  saved: boolean;
  evidence: {
    conversationId: string;
    title: string;
    messageId: string;
    text: string;
    at: string;
  }[];
}

const WITH_EVIDENCE = `EXISTS (
  SELECT 1 FROM memory_preview_evidence e WHERE e.candidate_id = c.id)`;

function quoted(evidence: CandidateRow['evidence'][number]): MemoryPreviewEvidence {
  return {
    conversationId: evidence.conversationId,
    title: evidence.title,
    messageId: evidence.messageId,
    quote: ellipsize(oneLine(redactText(evidence.text)), MEMORY_PREVIEW_QUOTE_MAX_LENGTH),
    at: new Date(evidence.at).toISOString(),
  };
}

export async function previewCandidates(
  db: Queryable,
  previewId: string,
): Promise<PreviewCandidates> {
  const { rows: totals } = await db.query<{ candidates: number; secret: number; safety: number }>(
    `SELECT
       (SELECT count(*)::int FROM memory_preview_candidates c
        WHERE c.preview_id = $1 AND ${WITH_EVIDENCE}) AS candidates,
       (SELECT count(*)::int FROM memory_preview_evidence e
        WHERE e.preview_id = $1 AND e.dropped = 'secret') AS secret,
       (SELECT count(*)::int FROM memory_preview_evidence e
        WHERE e.preview_id = $1 AND e.dropped = 'safety') AS safety`,
    [previewId],
  );
  const { rows } = await db.query<CandidateRow>(
    `SELECT c.id, c.body, c.teammate_id, t.name AS teammate_name,
       CASE WHEN c.teammate_id IS NULL
         THEN EXISTS (SELECT 1 FROM about_me_lines l
           WHERE l.workspace_id = c.workspace_id AND lower(regexp_replace(
               btrim(regexp_replace(l.text, '\\s+', ' ', 'g')), '[.!?]+$', '')) = c.body_key)
         ELSE EXISTS (SELECT 1 FROM teammate_memory_lines l
           WHERE l.teammate_id = c.teammate_id AND l.body_key = c.body_key)
       END AS saved,
       s.evidence
     FROM memory_preview_candidates c
     LEFT JOIN teammates t ON t.id = c.teammate_id
     JOIN LATERAL (
       SELECT count(*) AS pointers, jsonb_agg(jsonb_build_object(
           'conversationId', v.id, 'title', v.title, 'messageId', m.id, 'text', m.content,
           'at', m.created_at) ORDER BY m.created_at DESC) AS evidence
       FROM memory_preview_evidence e
       JOIN chat_review_habits k ON k.id = e.habit_id
       JOIN messages m ON m.id = k.message_id
       JOIN conversations v ON v.id = k.conversation_id
       WHERE e.candidate_id = c.id
     ) s ON s.pointers > 0
     WHERE c.preview_id = $1
     ORDER BY s.pointers DESC, c.created_at, c.id LIMIT $2`,
    [previewId, MEMORY_PREVIEW_EXAMPLES],
  );
  return {
    count: totals[0]?.candidates ?? 0,
    dropped: { secret: totals[0]?.secret ?? 0, safety: totals[0]?.safety ?? 0 },
    examples: rows.map((row) => ({
      id: row.id,
      target:
        row.teammate_id && row.teammate_name
          ? { kind: 'spark', sparkId: row.teammate_id, name: row.teammate_name }
          : { kind: 'about_me' },
      text: row.body,
      alreadySaved: row.saved,
      evidence: row.evidence.map(quoted),
    })),
  };
}
