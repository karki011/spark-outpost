import type { AttentionItem } from '@spark-outpost/contracts';
import { listAttentionItems } from './attention-items.ts';
import type { Queryable } from './db.ts';

interface OwnedAttentionItem {
  item: AttentionItem;
  sparkId: string | null;
}

interface OwnerRow {
  key: string | null;
  conversation_id: string | null;
  spark_id: string | null;
}

const OWNERS = `
  SELECT 'approval:' || a.id AS key, NULL::uuid AS conversation_id,
    COALESCE(raised.id, c.teammate_id)::text AS spark_id
  FROM approvals a
  JOIN runs r ON r.id = a.run_id
  JOIN conversations c ON c.id = r.conversation_id
  LEFT JOIN teammates raised ON raised.workspace_id = c.workspace_id
    AND r.parent_run_id IS NOT NULL AND raised.id::text = r.route->'spark'->>'id'
  WHERE c.workspace_id = $1 AND a.id = ANY($2::uuid[])
  UNION ALL
  SELECT NULL::text, c.id, c.teammate_id::text
  FROM conversations c
  WHERE c.workspace_id = $1 AND c.id = ANY($3::uuid[]) AND c.teammate_id IS NOT NULL`;

const APPROVAL_PREFIX = 'approval:';
const RUN_DONE_PREFIX = 'run-done:';

export async function attentionWithOwners(
  db: Queryable,
  workspaceId: string,
  now: Date = new Date(),
): Promise<OwnedAttentionItem[]> {
  const items = await listAttentionItems(db, workspaceId, null, now);
  const approvalIds = items
    .filter((item) => item.kind === 'approval')
    .map((item) => item.key.slice(APPROVAL_PREFIX.length));
  const conversationIds = [...new Set(items.flatMap((item) => item.conversationId ?? []))];
  if (conversationIds.length === 0) return items.map((item) => ({ item, sparkId: null }));
  const { rows } = await db.query<OwnerRow>(OWNERS, [workspaceId, approvalIds, conversationIds]);
  const byKey = new Map<string, string | null>();
  const byChat = new Map<string, string | null>();
  for (const row of rows) {
    if (row.key !== null) byKey.set(row.key, row.spark_id);
    else if (row.conversation_id !== null) byChat.set(row.conversation_id, row.spark_id);
  }
  return items.map((item) => ({ item, sparkId: ownerOf(item, byKey, byChat) }));
}

function ownerOf(
  item: AttentionItem,
  byKey: ReadonlyMap<string, string | null>,
  byChat: ReadonlyMap<string, string | null>,
): string | null {
  if (item.kind === 'approval') return byKey.get(item.key) ?? null;
  if (item.conversationId === null) return null;
  return byChat.get(item.conversationId) ?? null;
}

export interface SparkAttention {
  needsYou: number;
  needsYouKeys: readonly string[];
  doneRunIds: ReadonlySet<string>;
}

export const NO_SPARK_ATTENTION: SparkAttention = {
  needsYou: 0,
  needsYouKeys: [],
  doneRunIds: new Set(),
};

export function sparkAttention(owned: readonly OwnedAttentionItem[]): Map<string, SparkAttention> {
  const bySpark = new Map<
    string,
    { needsYou: number; needsYouKeys: string[]; doneRunIds: Set<string> }
  >();
  for (const { item, sparkId } of owned) {
    if (sparkId === null || item.setAsideAt !== null || item.dismissedAt !== null) continue;
    const entry = bySpark.get(sparkId) ?? {
      needsYou: 0,
      needsYouKeys: [],
      doneRunIds: new Set<string>(),
    };
    bySpark.set(sparkId, entry);
    if (item.blocking) {
      entry.needsYou += 1;
      entry.needsYouKeys.push(item.key);
    }
    else if (item.kind === 'run-done' && item.readAt === null) {
      entry.doneRunIds.add(item.key.slice(RUN_DONE_PREFIX.length));
    }
  }
  return bySpark;
}
