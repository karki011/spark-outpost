import { GITHUB_REPO_PIN_LIMIT } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from './db.ts';

export const PIN_LIMIT_LINE = `${GITHUB_REPO_PIN_LIMIT} repositories are pinned. Unpin one to pin this.`;

export class RepoPinsError extends Error {}

export async function repoPins(db: Queryable, workspaceId: string): Promise<string[]> {
  const { rows } = await db.query<{ repo: string }>(
    'SELECT repo FROM github_repo_pins WHERE workspace_id = $1 ORDER BY position',
    [workspaceId],
  );
  return rows.map((row) => row.repo);
}

export function checkedPins(repos: readonly string[]): string[] {
  if (repos.length > GITHUB_REPO_PIN_LIMIT) throw new RepoPinsError(PIN_LIMIT_LINE);
  const keys = new Set(repos.map((repo) => repo.toLowerCase()));
  if (keys.size !== repos.length) throw new RepoPinsError('A repository can be pinned only once.');
  return [...repos];
}

export async function saveRepoPins(
  db: Db,
  workspaceId: string,
  repos: readonly string[],
): Promise<string[]> {
  const pins = checkedPins(repos);
  await withTransaction(db, async (client) => {
    await client.query('DELETE FROM github_repo_pins WHERE workspace_id = $1', [workspaceId]);
    await client.query(
      `INSERT INTO github_repo_pins (workspace_id, repo, repo_key, position)
       SELECT $1, pin.repo, lower(pin.repo), pin.at - 1
       FROM unnest($2::text[]) WITH ORDINALITY AS pin (repo, at)`,
      [workspaceId, pins],
    );
  });
  return pins;
}
