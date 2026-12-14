import type {
  CampLesson,
  CampLessonItem,
  CampLessonKind,
  CampMemoryAction,
  CampMemoryState,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { CampReadTimeout, verifyCamp } from './verify.ts';

interface Decision {
  kind: CampLessonKind;
  fingerprint: string;
  kept: boolean;
}

export class CampChanged extends Error {}

export async function campList(db: Queryable, workspaceId: string) {
  const { rows } = await db.query<{ id: string; name: string; root_path: string }>(
    'SELECT id,name,root_path FROM projects WHERE workspace_id=$1 ORDER BY name,id',
    [workspaceId],
  );
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of rows) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  return {
    camps: rows.map(({ id, name, root_path }) => ({
      id,
      name: duplicates.has(name) ? root_path : name,
    })),
  };
}

function items(facts: CampLesson[], decisions: Decision[]): CampLessonItem[] {
  const lessons: CampLessonItem[] = [];
  for (const fact of facts) {
    const decision = decisions.find((row) => row.kind === fact.kind);
    if (decision?.kept && decision.fingerprint !== fact.fingerprint) continue;
    const status =
      decision?.fingerprint !== fact.fingerprint ? 'pending' : decision.kept ? 'kept' : 'dismissed';
    lessons.push({ ...fact, status });
  }
  for (const row of decisions) {
    if (!row.kept || lessons.some((item) => item.kind === row.kind)) continue;
    lessons.push({
      kind: row.kind,
      fingerprint: row.fingerprint,
      status: 'stale',
      text: row.kind === 'manager' ? 'Package manager' : `The ${row.kind} script`,
      evidence: 'package.json changed or is unavailable.',
    });
  }
  return lessons;
}

async function state(
  db: Queryable,
  id: string,
  facts: CampLesson[],
  revision: string,
): Promise<CampMemoryState> {
  const { rows } = await db.query<Decision>(
    'SELECT kind,fingerprint,kept FROM camp_lessons WHERE project_id=$1 ORDER BY kind',
    [id],
  );
  return { enabled: true, revision, lessons: items(facts, rows) };
}

async function decide(
  db: Queryable,
  id: string,
  view: CampMemoryState,
  change: Exclude<CampMemoryAction, { action: 'enable' | 'disable' }>,
) {
  const { action, kind, fingerprint } = change;
  const item = view.lessons.find((row) => row.kind === kind && row.fingerprint === fingerprint);
  if (!item) throw new CampChanged();
  if (action === 'restore' || action === 'remove') {
    if (
      action === 'restore'
        ? item.status !== 'dismissed'
        : item.status !== 'kept' && item.status !== 'stale'
    )
      throw new CampChanged();
    await db.query('DELETE FROM camp_lessons WHERE project_id=$1 AND kind=$2', [id, kind]);
    return;
  }
  const kept = action === 'keep';
  if (item.status === (kept ? 'kept' : 'dismissed')) return;
  if (item.status !== 'pending') throw new CampChanged();
  await db.query(
    `INSERT INTO camp_lessons(project_id,kind,fingerprint,kept) VALUES($1,$2,$3,$4)
    ON CONFLICT(project_id,kind) DO UPDATE SET fingerprint=excluded.fingerprint,kept=excluded.kept`,
    [id, kind, fingerprint, kept],
  );
}

export async function campMemory(
  db: Db,
  workspaceId: string,
  id: string,
  change?: CampMemoryAction,
): Promise<CampMemoryState | null> {
  const { rows } = await db.query<{
    root_path: string;
    enabled: boolean;
    revision: string;
    decisions: Decision[];
  }>(
    `SELECT root_path, camp_lessons_enabled AS enabled, camp_lessons_revision AS revision,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'fingerprint', fingerprint, 'kept', kept) ORDER BY kind)
         FROM camp_lessons WHERE project_id=p.id), '[]'::jsonb) AS decisions
     FROM projects p WHERE workspace_id=$1 AND id=$2`,
    [workspaceId, id],
  );
  const camp = rows[0];
  if (!camp) return null;
  if (change && change.revision !== camp.revision) throw new CampChanged();
  const enabled = change && !('kind' in change) ? change.action === 'enable' : camp.enabled;
  let facts: CampLesson[] = [];
  if (enabled) {
    try {
      facts = await verifyCamp(camp.root_path);
    } catch (error) {
      if (!(error instanceof CampReadTimeout)) throw error;
      if (change) throw error;
      return { enabled, revision: camp.revision, timedOut: true, lessons: [] };
    }
  }
  const snapshot = {
    enabled,
    revision: camp.revision,
    lessons: enabled ? items(facts, camp.decisions) : [],
  };
  if (!change) return snapshot;
  return withTransaction(db, async (client) => {
    const updated = await client.query<{ revision: string }>(
      `UPDATE projects SET camp_lessons_enabled=$4,camp_lessons_revision=gen_random_uuid()
       WHERE workspace_id=$1 AND id=$2 AND camp_lessons_revision=$3 AND root_path=$5
       RETURNING camp_lessons_revision AS revision`,
      [workspaceId, id, change.revision, enabled, camp.root_path],
    );
    const revision = updated.rows[0]?.revision;
    if (!revision) throw new CampChanged();
    if ('kind' in change) {
      if (!enabled) throw new CampChanged();
      await decide(client, id, snapshot, change);
    }
    return enabled ? state(client, id, facts, revision) : { enabled, revision, lessons: [] };
  });
}
