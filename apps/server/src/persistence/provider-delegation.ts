import {
  REMEMBER_PROVIDERS,
  delegationPairs,
  SPARK_ACTION_KIND,
  type Approval,
  type ApprovalOption,
} from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';
export async function rememberDelegation(client: Queryable, workspaceId: string, pairs: string[]) {
  const saved = await client.query(
    `INSERT INTO profiles (workspace_id, delegation_pairs) VALUES ($1,$2::text[])
         ON CONFLICT (workspace_id) DO UPDATE SET delegation_pairs =
           ARRAY(SELECT DISTINCT pair FROM unnest(profiles.delegation_pairs || EXCLUDED.delegation_pairs) pair ORDER BY pair),
           updated_at=now()
         WHERE profiles.chat_delegation`,
    [workspaceId, pairs],
  );
  return Boolean(saved.rowCount);
}

export async function providerConsent(db: Queryable, workspaceId: string, pairs: string[]) {
  if (!pairs.length) return true;
  const { rowCount } = await db.query(
    'SELECT 1 FROM profiles WHERE workspace_id=$1 AND chat_delegation AND delegation_pairs @> $2::text[]',
    [workspaceId, pairs],
  );
  return Boolean(rowCount);
}

export function rememberedPairs(approval: Approval, option: ApprovalOption) {
  const action = approval.payload.sparkAction;
  return approval.kind === SPARK_ACTION_KIND &&
    action?.action === 'start_threads' &&
    option.optionId === REMEMBER_PROVIDERS &&
    option.kind === 'allow_always'
    ? delegationPairs(action)
    : null;
}
