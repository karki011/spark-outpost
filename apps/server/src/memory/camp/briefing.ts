import {
  MEMORY_LINE_MAX_LENGTH,
  SPARK_MEMORY_MAX_CHARS,
  SPARK_MEMORY_MAX_LINES,
  memoryLineKey,
  type CampBriefing,
  type CampFoundChoice,
  type CampLesson,
  type CampLessonKind,
  type CampMemoryLine,
  type CampMemoryList,
  type CampSection,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { lockLines, usedChars } from '../line-store.ts';
import { looksSecret } from '../line-text.ts';
import { campSuggested, campSuggestedCounts } from '../suggested/store.ts';
import { addLesson, campLines } from './lines.ts';
import { CampReadTimeout, verifyCamp } from './verify.ts';

const PREVIEW_LINES = 3;

export interface Camp {
  id: string;
  name: string;
  root_path: string;
}

export interface CampLineRow {
  id: string;
  section: CampSection;
  body: string;
  source: CampMemoryLine['source'];
  lesson_kind: CampLessonKind | null;
  lesson_fingerprint: string | null;
  conversation_id: string | null;
  conversation_title: string | null;
  revision: number;
  created_at: Date;
}

interface Decision {
  kind: CampLessonKind;
  fingerprint: string;
  kept: boolean;
}

export class CampFactChanged extends Error {}

export function verifiedBy(row: CampLineRow, facts: readonly CampLesson[]): boolean {
  if (!row.lesson_kind) return true;
  return facts.some(
    (fact) => fact.kind === row.lesson_kind && fact.fingerprint === row.lesson_fingerprint,
  );
}

export async function campLineRows(db: Queryable, campId: string): Promise<CampLineRow[]> {
  const { rows } = await db.query<CampLineRow>(
    `SELECT l.id, l.section, l.body, l.source, l.lesson_kind, l.lesson_fingerprint,
       l.conversation_id, c.title AS conversation_title, l.revision, l.created_at
     FROM camp_memory_lines l LEFT JOIN conversations c ON c.id = l.conversation_id
     WHERE l.project_id = $1 ORDER BY l.position, l.created_at, l.id`,
    [campId],
  );
  return rows;
}

async function decisions(db: Queryable, campId: string): Promise<Decision[]> {
  const { rows } = await db.query<Decision>(
    'SELECT kind, fingerprint, kept FROM camp_lessons WHERE project_id = $1',
    [campId],
  );
  return rows;
}

async function campFacts(camp: Camp): Promise<CampLesson[] | null> {
  try {
    return await verifyCamp(camp.root_path);
  } catch (error) {
    if (error instanceof CampReadTimeout) return null;
    throw error;
  }
}

export async function adoptKeptLessons(db: Db, workspaceId: string, camp: Camp): Promise<void> {
  if (!(await decisions(db, camp.id)).some((row) => row.kept)) return;
  const facts = await campFacts(camp);
  if (!facts?.length) return;
  await withTransaction(db, async (client) => {
    await lockLines(client, campLines(workspaceId, camp.id));
    const held = await client.query<Pick<Camp, 'root_path'>>(
      'SELECT root_path FROM projects WHERE id = $1 AND workspace_id = $2 FOR SHARE',
      [camp.id, workspaceId],
    );
    if (held.rows[0]?.root_path !== camp.root_path) return;
    for (const { kind, fingerprint, kept } of await decisions(client, camp.id)) {
      const fact = facts.find((entry) => entry.kind === kind && entry.fingerprint === fingerprint);
      if (!kept) continue;
      const added = fact && (await addLesson(client, workspaceId, camp.id, fact)).outcome;
      if (added === 'missing') return;
      if (added === 'full') continue;
      await client.query('DELETE FROM camp_lessons WHERE project_id = $1 AND kind = $2', [
        camp.id,
        kind,
      ]);
    }
  });
}

export async function campList(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<CampMemoryList> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    root_path: string;
    shared: boolean;
    lines: { section: CampSection; text: string }[];
    changed_at: Date | null;
  }>(
    `SELECT p.id, p.name, p.root_path, count(*) OVER (PARTITION BY p.name) > 1 AS shared,
       l.lines, l.changed_at
     FROM projects p LEFT JOIN LATERAL (
       SELECT COALESCE(jsonb_agg(jsonb_build_object('section', section, 'text', body)
           ORDER BY position, created_at, id), '[]'::jsonb) AS lines,
         max(updated_at) AS changed_at
       FROM camp_memory_lines WHERE project_id = p.id
     ) l ON true
     WHERE p.workspace_id = $1 ORDER BY l.changed_at DESC NULLS LAST, p.name, p.id`,
    [workspaceId],
  );
  const waiting = await campSuggestedCounts(db, workspaceId, now);
  const camps = rows.map((row) => ({
    id: row.id,
    name: row.shared ? row.root_path : row.name,
    lines: row.lines.length,
    preview: row.lines.filter((line) => !looksSecret(line.text)).slice(0, PREVIEW_LINES),
    suggested: waiting.get(row.id) ?? 0,
    changedAt: row.changed_at?.toISOString() ?? null,
  }));
  return {
    camps: [
      ...camps.filter((camp) => camp.suggested > 0),
      ...camps.filter((camp) => camp.suggested === 0),
    ],
  };
}

export async function findCamp(db: Queryable, workspaceId: string, campId: string) {
  const { rows } = await db.query<Camp>(
    'SELECT id, name, root_path FROM projects WHERE workspace_id = $1 AND id = $2',
    [workspaceId, campId],
  );
  return rows[0] ?? null;
}

async function aboutMeCount(db: Queryable, workspaceId: string): Promise<number> {
  const { rows } = await db.query<{ lines: number }>(
    `SELECT count(*)::int AS lines FROM about_me_lines
     WHERE workspace_id = $1 AND text !~ '^#{1,3}\\s'`,
    [workspaceId],
  );
  return rows[0]?.lines ?? 0;
}

export async function campBriefing(
  db: Db,
  workspaceId: string,
  campId: string,
  now: Date,
): Promise<CampBriefing | null> {
  const camp = await findCamp(db, workspaceId, campId);
  if (!camp) return null;
  await adoptKeptLessons(db, workspaceId, camp);
  const [facts, rows, decided, aboutMe, suggested] = await Promise.all([
    campFacts(camp),
    campLineRows(db, campId),
    decisions(db, campId),
    aboutMeCount(db, workspaceId),
    campSuggested(db, workspaceId, campId, now),
  ]);
  const settled = (fact: CampLesson) =>
    decided.some((row) => row.kind === fact.kind && row.fingerprint === fact.fingerprint) ||
    rows.some((row) =>
      row.lesson_kind
        ? row.lesson_kind === fact.kind && verifiedBy(row, [fact])
        : memoryLineKey(row.body) === memoryLineKey(fact.text),
    );
  return {
    campId,
    name: camp.name,
    lines: rows.map((row) => ({
      id: row.id,
      section: row.section,
      text: row.body,
      source: row.source,
      conversationId: row.conversation_id,
      conversationTitle: row.conversation_title,
      revision: row.revision,
      held: looksSecret(row.body),
      paused: !verifiedBy(row, facts ?? []),
      createdAt: row.created_at.toISOString(),
    })),
    found: (facts ?? []).filter((fact) => !settled(fact)),
    suggested,
    usedChars: usedChars(rows),
    maxChars: SPARK_MEMORY_MAX_CHARS,
    maxLines: SPARK_MEMORY_MAX_LINES,
    lineMaxLength: MEMORY_LINE_MAX_LENGTH,
    aboutMe,
  };
}

export async function chooseFound(
  db: Db,
  workspaceId: string,
  camp: Camp,
  { action, kind, fingerprint }: CampFoundChoice,
): Promise<'done' | 'full' | 'missing'> {
  const facts = await verifyCamp(camp.root_path);
  const fact = facts.find((entry) => entry.kind === kind && entry.fingerprint === fingerprint);
  if (!fact) throw new CampFactChanged();
  return withTransaction(db, async (client) => {
    await lockLines(client, campLines(workspaceId, camp.id));
    if (!(await findCamp(client, workspaceId, camp.id))) return 'missing';
    if (action === 'add') {
      const added = await addLesson(client, workspaceId, camp.id, fact);
      return added.outcome === 'full' || added.outcome === 'missing' ? added.outcome : 'done';
    }
    await client.query(
      `INSERT INTO camp_lessons (project_id, kind, fingerprint, kept) VALUES ($1, $2, $3, false)
       ON CONFLICT (project_id, kind) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, kept = false`,
      [camp.id, kind, fingerprint],
    );
    return 'done';
  });
}
