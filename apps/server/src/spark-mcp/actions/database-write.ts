import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  putConversationTagsRequestSchema,
  SPARK_RUN_TAGS_PER_CHAT,
  RENAMED_TITLE_MAX_LENGTH,
  WORK_ITEM_TITLE_MAX,
  type SparkAction,
} from '@spark-outpost/contracts';
import { redactText } from '../../audit/redact.ts';
import { withTransaction, type Queryable } from '../../persistence/db.ts';
import { LISTED_CHAT } from '../../persistence/conversation-search.ts';
import { sparkTool, SparkToolError, type SparkToolContext } from '../tool.ts';
import { proposeAction } from './confirm.ts';

type Write = Extract<SparkAction, { action: 'db_write' }>;
type Row = Write['rows'][number];
const invalid = () =>
  new SparkToolError(
    'Use spark_db_schema for allowed writes. Use literal values, exact row IDs and no comments.',
  );
const stale = () =>
  new SparkToolError('Rows changed or unavailable. Nothing applied. Request a fresh preview.');
const literal = "'(?:[^']|'')*'";
const idList = "\\s*(?:=\\s*('[a-f0-9-]+')|in\\s*\\(([a-f0-9',\\s-]+)\\))";
const update = new RegExp(
  `^update\\s+(chats|work_items|message_annotations)\\s+set\\s+(title|note)\\s*=\\s*(${literal})\\s+where\\s+id${idList}$`,
  'i',
);
const insertTag = new RegExp(
  `^insert\\s+into\\s+conversation_tags\\s*\\(\\s*conversation_id\\s*,\\s*key\\s*,\\s*value\\s*\\)\\s*values\\s*\\(\\s*'([a-f0-9-]+)'\\s*,\\s*'([a-z0-9_-]+)'\\s*,\\s*(${literal})\\s*\\)$`,
  'i',
);
const editTag = new RegExp(
  `^(?:delete\\s+from\\s+conversation_tags|update\\s+conversation_tags\\s+set\\s+value\\s*=\\s*(${literal}))\\s+where\\s+conversation_id${idList}\\s+and\\s+key\\s*=\\s*'([a-z0-9_-]+)'$`,
  'i',
);

function ids(input: string) {
  const values = input.split(',').map((v) => v.trim().toLowerCase());
  if (
    values.length > 10 ||
    new Set(values).size !== values.length ||
    values.some((v) => !/^'[0-9a-f-]{36}'$/.test(v) || !z.uuid().safeParse(v.slice(1, -1)).success)
  )
    throw invalid();
  return values.map((v) => v.slice(1, -1)).sort();
}

function value(input: string, max: number) {
  const text = input.slice(1, -1).replaceAll("''", "'");
  if (
    !text ||
    text.trim() !== text ||
    text.length > max ||
    redactText(text) !== text ||
    /[\\\p{Cc}\p{Cf}]/u.test(text)
  )
    throw invalid();
  return text;
}

function parseWrite(input: string) {
  if (input.length > 2048 || /[\p{Cf}]/u.test(input) || redactText(input) !== input)
    throw invalid();
  const sql = input.trim().replace(/;$/, '').trim();
  const edit = update.exec(sql);
  if (edit) {
    const table = edit[1]!.toLowerCase();
    const field = table === 'message_annotations' ? 'note' : 'title';
    if (edit[2]!.toLowerCase() !== field) throw invalid();
    const max =
      table === 'chats'
        ? RENAMED_TITLE_MAX_LENGTH
        : table === 'work_items'
          ? WORK_ITEM_TITLE_MAX
          : 2000;
    return {
      table,
      field: table + '.' + field,
      ids: ids(edit[4] ?? edit[5]!),
      after: value(edit[3]!, max),
      insert: false,
      key: null,
    };
  }
  const add = insertTag.exec(sql);
  const change = editTag.exec(sql);
  if (!add && !change) throw invalid();
  const key = add?.[2] ?? change![4]!;
  const raw = add?.[3] ?? change?.[1];
  const after = raw ? value(raw, 64) : null;
  if (
    !putConversationTagsRequestSchema.safeParse({ tags: [{ key, value: after ?? 'delete' }] })
      .success
  )
    throw invalid();
  return {
    table: 'conversation_tags',
    field: 'Tag ' + key,
    ids: ids(add ? "'" + add[1] + "'" : (change![2] ?? change![3]!)),
    after,
    insert: !!add,
    key,
  };
}

async function preview(
  db: Queryable,
  workspace: string,
  sql: string,
  locking = false,
): Promise<Write> {
  const plan = parseWrite(sql);
  const joins =
    plan.table === 'work_items'
      ? 'JOIN work_items x ON x.conversation_id=c.id AND x.workspace_id=$1'
      : plan.table === 'message_annotations'
        ? 'JOIN message_annotations x ON x.conversation_id=c.id'
        : '';
  const alias = joins ? 'x' : 'c';
  const column = plan.table === 'message_annotations' ? 'note' : 'title';
  const { rows } = await db.query<{ id: string; before: string; version: string }>(
    `SELECT ${alias}.id, ${alias}.${column} AS before, ${alias}.xmin::text AS version FROM conversations c ${joins}
 WHERE ${LISTED_CHAT} AND ${alias}.id=ANY($2::uuid[]) ORDER BY ${alias}.id ${locking ? 'FOR UPDATE' : ''}`,
    [workspace, plan.ids],
  );
  if (rows.length !== plan.ids.length) throw stale();
  const changes: Row[] = [];
  for (const row of rows) {
    let before: string | null = row.before;
    let version = row.version;
    if (plan.key) {
      const tags = await db.query<{ key: string; value: string; version: string }>(
        `SELECT key,value,xmin::text AS version FROM conversation_tags WHERE conversation_id=$1 ${locking ? 'FOR UPDATE' : ''}`,
        [row.id],
      );
      const tag = tags.rows.find((t) => t.key === plan.key);
      if (plan.insert === !!tag || (plan.insert && tags.rows.length >= SPARK_RUN_TAGS_PER_CHAT))
        throw stale();
      before = tag?.value ?? null;
      version = tag?.version ?? 'absent';
    }
    if (
      before === plan.after ||
      (before !== null && (redactText(before) !== before || /[\p{Cf}]/u.test(before)))
    )
      throw invalid();
    changes.push({ id: row.id, field: plan.field, before, after: plan.after, version });
  }
  if (JSON.stringify(changes).length > 10000)
    throw new SparkToolError('Preview too large. Select fewer rows.');
  return { action: 'db_write', sql, rows: changes };
}

export const databaseWriteTool = sparkTool({
  name: 'spark_db_write',
  title: 'Request a database change',
  acts: true,
  privateData: true,
  description: 'SQL write per spark_db_schema. Always needs user approval.',
  input: { sql: z.string().min(1).max(2048) },
  run: async ({ sql }, context) => {
    const action = await preview(context.deps.db, context.scope.workspaceId, sql);
    return proposeAction(context, action, { alwaysAsk: true, declineName: 'Deny' });
  },
});

export async function applyDatabaseWrite(
  { deps, scope }: SparkToolContext,
  action: Write,
  approvalId: string | null,
) {
  const plan = parseWrite(action.sql);
  await withTransaction(deps.db, async (db) => {
    await db.query("SET LOCAL lock_timeout='1s'");
    await db.query("SET LOCAL statement_timeout='3s'");
    const card = await db.query(
      `SELECT id FROM approvals WHERE id=$1 AND run_id=$2 AND status='allowed'
 AND decided_by='user' AND scope='once' AND decision_option_id='confirm'
 AND payload->'sparkAction'=$3::jsonb AND payload->'sparkResult'->>'state'='running' FOR UPDATE`,
      [approvalId, scope.runId, JSON.stringify(action)],
    );
    if (!card.rowCount) throw new SparkToolError('This change needs a one-time user approval.');
    const fresh = await preview(db, scope.workspaceId, action.sql, true);
    if (!isDeepStrictEqual(fresh, action)) throw stale();
    for (const { id, after } of action.rows) {
      let result;
      if (plan.key) {
        result = plan.insert
          ? await db.query(
              'INSERT INTO conversation_tags(conversation_id,key,value) VALUES($1,$2,$3)',
              [id, plan.key, after],
            )
          : after === null
            ? await db.query('DELETE FROM conversation_tags WHERE conversation_id=$1 AND key=$2', [
                id,
                plan.key,
              ])
            : await db.query(
                'UPDATE conversation_tags SET value=$3 WHERE conversation_id=$1 AND key=$2',
                [id, plan.key, after],
              );
      } else if (plan.table === 'chats') {
        result = await db.query(
          "UPDATE conversations SET title=$2,title_source='user' WHERE id=$1",
          [id, after],
        );
      } else if (plan.table === 'work_items') {
        result = await db.query('UPDATE work_items SET title=$2,updated_at=now() WHERE id=$1', [
          id,
          after,
        ]);
        await db.query(
          "INSERT INTO work_events(id,work_item_id,kind,cause) VALUES(gen_random_uuid(),$1,'title_changed','user')",
          [id],
        );
      } else {
        result = await db.query('UPDATE message_annotations SET note=$2 WHERE id=$1', [id, after]);
      }
      if (result.rowCount !== 1) throw stale();
    }
  });
  return {
    message: `Applied ${action.rows.length} approved ${action.rows.length === 1 ? 'change' : 'changes'}.`,
    url: null,
  };
}
