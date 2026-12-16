import type { Queryable } from './db.ts';

export function effectiveAcpV2(saved: boolean | null): boolean {
  return saved ?? process.env.SPARK_ACP_V2 === '1';
}

export async function acpV2Enabled(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query<{ acp_v2: boolean | null }>(
    'SELECT acp_v2 FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return effectiveAcpV2(rows[0]?.acp_v2 ?? null);
}
