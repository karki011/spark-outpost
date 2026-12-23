import { z } from 'zod';
import { CHAT_SHARE_UNTRUSTED_NOTE } from '../../chat-share/digest.ts';
import { LISTED_CHAT } from '../../persistence/conversation-search.ts';
import { withTransaction } from '../../persistence/db.ts';
import { sparkTool, SparkToolError } from '../tool.ts';
import { compileAudit, functions } from './audit-sql.ts';

const tables = {
  conversation_tags: 'conversation_id, key, value',
  work_items: 'id, conversation_id, status',
  message_annotations: 'id, conversation_id, kind',
  chats: 'id, created_at, updated_at, archived_at',
  runs: 'id, chat_id, parent_run_id, provider, model, role, status, created_at, started_at, finished_at, duration_ms, tool_call_count, input_tokens, output_tokens, cached_read_tokens, total_tokens, cost_usd',
  messages: 'id, chat_id, run_id, role, created_at',
  approvals: 'id, run_id, kind, status, created_at, decided_at',
};

const views = `WITH chats (${tables.chats}) AS (
  SELECT c.id,c.created_at,c.updated_at,c.archived_at FROM conversations c WHERE ${LISTED_CHAT}
), runs (${tables.runs}) AS (
  SELECT r.id,r.conversation_id,r.parent_run_id,r.provider,coalesce(r.used_model,r.model),r.role,r.status,
    r.created_at,r.started_at,r.finished_at,r.duration_ms,r.tool_call_count,r.input_tokens,r.output_tokens,
    r.cached_read_tokens,coalesce(r.total_tokens,r.input_tokens+r.output_tokens),r.cost_usd
  FROM runs r JOIN chats c ON r.conversation_id=c.id
), messages (${tables.messages}) AS (
  SELECT m.id,m.conversation_id,m.run_id,m.role,m.created_at FROM messages m JOIN chats c ON m.conversation_id=c.id
), approvals (${tables.approvals}) AS (
  SELECT a.id,a.run_id,a.kind,a.status,a.created_at,a.decided_at FROM approvals a JOIN runs r ON r.id=a.run_id
), conversation_tags AS (
 SELECT t.conversation_id,t.key,t.value FROM conversation_tags t JOIN chats c ON c.id=t.conversation_id
), work_items AS (
 SELECT w.id,w.conversation_id,w.status FROM work_items w JOIN chats c ON c.id=w.conversation_id WHERE w.workspace_id=$1
), message_annotations AS (
 SELECT a.id,a.conversation_id,a.kind FROM message_annotations a JOIN chats c ON c.id=a.conversation_id
) `;

export const databaseTools = [
  sparkTool({
    name: 'spark_db_schema',
    title: 'Chat audit schema',
    description: 'Tables and joins for spark_db_query.',
    input: {},
    run: async () => ({
      tables,
      writes: [
        "spark_db_write always requires the user's one-time approval. One statement, string literals and up to 10 exact IDs. Use id IN ('uuid','uuid') for batches.",
        "UPDATE chats SET title='New title' WHERE id='uuid' (also work_items.title or message_annotations.note)",
        "INSERT INTO conversation_tags (conversation_id,key,value) VALUES ('uuid','key','value')",
        "UPDATE conversation_tags SET value='new' WHERE conversation_id='uuid' AND key='key'",
        "DELETE FROM conversation_tags WHERE conversation_id='uuid' AND key='key'",
      ],
      joins: 'chat_id = chats.id, run_id and parent_run_id = runs.id',
      functions,
      sql: 'One PostgreSQL SELECT, INNER/LEFT JOIN ON, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT (max 50), OFFSET. Use ISO dates. No subqueries or casts. Order by a unique key for paging.',
      scope:
        'Listed chats including archived. Use spark_chat_history for text and spark_audit for steps. Null usage or cost means unknown.',
      example:
        'SELECT provider, status, count(*) AS n FROM runs GROUP BY provider, status ORDER BY n DESC',
    }),
  }),
  sparkTool({
    name: 'spark_db_query',
    privateData: true,
    title: 'Query chat records',
    description: 'Read-only SQL across workspace chat metadata. See spark_db_schema.',
    input: { sql: z.string().min(1).max(2048) },
    run: async ({ sql }, { deps, scope }) => {
      const query = compileAudit(sql, scope.workspaceId, Object.keys(tables));
      try {
        return await withTransaction(deps.db, async (client) => {
          await client.query('SET TRANSACTION READ ONLY');
          await client.query("SET LOCAL statement_timeout = '2s'");
          await client.query("SET LOCAL lock_timeout = '500ms'");
          await client.query("SET LOCAL work_mem = '2MB'");
          const result = await client.query<unknown[]>({
            text: views + query.text,
            values: query.values,
            rowMode: 'array',
          });
          const rows: unknown[][] = [];
          let size = 0;
          for (const row of result.rows.slice(0, query.limit)) {
            size += JSON.stringify(row).length;
            if (size > 12500) break;
            rows.push(row.map((cell) => (cell instanceof Date ? cell.toISOString() : cell)));
          }
          if (!rows.length && result.rows.length)
            throw new SparkToolError('Row too large. Select fewer columns.');
          return {
            columns: result.fields.map((field) => field.name),
            rows,
            ...(result.rows.length > rows.length ? { nextOffset: query.offset + rows.length } : {}),
            untrusted: CHAT_SHARE_UNTRUSTED_NOTE,
          };
        });
      } catch (error) {
        if (error instanceof SparkToolError) throw error;
        if (
          error instanceof Error &&
          'code' in error &&
          (error.code === '57014' || error.code === '55P03')
        )
          throw new SparkToolError('Query timed out. Narrow the date range or simplify joins.');
        throw new SparkToolError(
          'Query failed. Check columns, types and grouping against spark_db_schema.',
        );
      }
    },
  }),
];
