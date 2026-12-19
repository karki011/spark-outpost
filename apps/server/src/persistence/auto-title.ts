import { categorySchema, type TitleSource } from '@spark-outpost/contracts';
import {
  decideAutoTitle,
  decideLiveTitle,
  type AutoTitle,
  type LiveTitle,
} from '../titles/auto-title.ts';
import { cleanSessionTitle } from '../titles/session-title.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import type { Lease } from './jobs.ts';
import { holdsLease } from './run-events.ts';

export async function recordSuggestedTitle(
  db: Queryable,
  runId: string,
  title: string,
): Promise<void> {
  await db.query('UPDATE runs SET suggested_title = $2 WHERE id = $1', [runId, title]);
}

interface TitleRow {
  conversation_id: string;
  category: string | null;
  request: string;
  title: string;
  title_source: TitleSource;
  title_category: string | null;
  suggested: string | null;
  has_linked_ticket: boolean;
}

const HAS_LINKED_TICKET = `EXISTS (
         SELECT 1 FROM conversation_tickets ct
         WHERE ct.conversation_id = r.conversation_id AND ct.state = 'linked'
         UNION ALL
         SELECT 1 FROM task_tickets tt JOIN tasks t ON t.id = tt.task_id
         WHERE t.conversation_id = r.conversation_id
       )`;

const asCategory = (value: string | null) => categorySchema.safeParse(value).data ?? null;

export async function applyAutoTitle(db: Queryable, runId: string): Promise<AutoTitle | null> {
  const { rows } = await db.query<TitleRow>(
    `SELECT r.conversation_id, r.category, m.content AS request, c.title, c.title_source,
       c.title_category,
       (SELECT s.suggested_title FROM runs s
        WHERE (s.id = r.id OR s.parent_run_id = r.id) AND s.suggested_title IS NOT NULL
        ORDER BY s.id = r.id DESC, s.created_at LIMIT 1) AS suggested,
       ${HAS_LINKED_TICKET} AS has_linked_ticket
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     JOIN messages m ON m.id = r.user_message_id
     WHERE r.id = $1 AND r.parent_run_id IS NULL
     FOR UPDATE OF c`,
    [runId],
  );
  const row = rows[0];
  if (!row || row.has_linked_ticket) return null;
  const decided = decideAutoTitle(
    { title: row.title, source: row.title_source, category: asCategory(row.title_category) },
    {
      suggested: row.suggested,
      category: asCategory(row.category),
      request: row.request,
    },
  );
  if (!decided) return null;
  await db.query(
    `UPDATE conversations SET title = $2, title_source = 'auto', title_category = $3
     WHERE id = $1 AND title_source <> 'user'`,
    [row.conversation_id, decided.title, decided.category],
  );
  await recordTitleAdvice(db, runId, decided.title, decided.origin);
  return decided;
}

async function recordTitleAdvice(
  db: Queryable,
  runId: string,
  text: string,
  origin: AutoTitle['origin'],
): Promise<void> {
  await db.query(
    `UPDATE run_advice SET body = body || jsonb_build_object('title', $2::jsonb)
     WHERE run_id = $1 AND purpose = 'intake'`,
    [runId, JSON.stringify({ text, origin })],
  );
}

interface LiveTitleRow {
  conversation_id: string;
  category: string | null;
  title: string;
  title_source: TitleSource;
  has_linked_ticket: boolean;
  names_spark_sent: string[];
}

export async function applyReportedTitle(
  db: Db,
  lease: Lease,
  reported: string,
  secretValues: readonly string[],
): Promise<LiveTitle> {
  const { runId } = lease;
  return withTransaction(db, async (client) => {
    if (!(await holdsLease(client, lease))) return 'keep';
    await client.query(
      `SELECT 1 FROM conversations c JOIN runs r ON r.conversation_id = c.id
       WHERE r.id = $1 FOR UPDATE OF c`,
      [runId],
    );
    const { rows } = await client.query<LiveTitleRow>(
      `SELECT r.conversation_id, r.category, c.title, c.title_source,
         ${HAS_LINKED_TICKET} AS has_linked_ticket,
         ARRAY(SELECT ps.agent_title FROM provider_sessions ps
               WHERE ps.conversation_id = r.conversation_id AND ps.agent_title IS NOT NULL
         ) AS names_spark_sent
       FROM runs r
       JOIN conversations c ON c.id = r.conversation_id
       WHERE r.id = $1 AND r.parent_run_id IS NULL`,
      [runId],
    );
    const row = rows[0];
    if (!row) return 'keep';
    const decided = decideLiveTitle(
      {
        title: row.title,
        source: row.title_source,
        hasLinkedTicket: row.has_linked_ticket,
        namesSparkSent: row.names_spark_sent.flatMap(
          (name) => cleanSessionTitle(name, secretValues) ?? [],
        ),
      },
      reported,
    );
    if (decided !== 'show') return decided;
    await client.query(
      `UPDATE conversations SET title = $2, title_source = 'auto', title_category = $3
       WHERE id = $1`,
      [row.conversation_id, reported, asCategory(row.category)],
    );
    await recordTitleAdvice(client, runId, reported, 'agent');
    await client.query(`SELECT pg_notify('changes', $1)`, [
      JSON.stringify({ kind: 'conversation', conversationId: row.conversation_id, runId: null }),
    ]);
    return decided;
  });
}
