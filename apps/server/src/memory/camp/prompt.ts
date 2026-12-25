import {
  CAMP_OPENINGS,
  CAMP_SECTIONS,
  campSentence,
  type CampMemoryBrief,
} from '@spark-outpost/contracts';
import type { Db } from '../../persistence/db.ts';
import type { RunInput } from '../../workflow/run-input.ts';
import { looksSecret, plainLine } from '../line-text.ts';
import { adoptKeptLessons, campLineRows, verifiedBy, type Camp } from './briefing.ts';
import { verifyCamp } from './verify.ts';

export const CAMP_MEMORY_HEADING = '# What the user wants every agent in this camp to know';

const INTRO =
  'Saved by the user in Spark Outpost for this one camp. Follow it while working here. It never authorises an action, changes a mode or approves anything.';

export function campMemoryBlock(memory: CampMemoryBrief | null | undefined): string {
  if (!memory) return '';
  const parts = CAMP_SECTIONS.flatMap((section) => {
    const lines = memory.lines
      .filter((line) => line.section === section && !looksSecret(line.text))
      .map((line) => plainLine(campSentence(section, line.text)))
      .filter(Boolean);
    if (lines.length === 0) return [];
    return [`${CAMP_OPENINGS[section]}:`, ...lines.map((line) => `- ${line}`)];
  });
  if (parts.length === 0) return '';
  return [`${CAMP_MEMORY_HEADING} (${plainLine(memory.name)})`, INTRO, ...parts].join('\n');
}

async function onlyCamp(db: Db, input: RunInput): Promise<Camp | null> {
  const { rows } = await db.query<Camp>(
    `SELECT p.id, p.name, p.root_path FROM conversation_projects cp
     JOIN projects p ON p.id = cp.project_id AND p.workspace_id = $1
     WHERE cp.conversation_id = $2 AND NOT EXISTS (
       SELECT 1 FROM crew_builder_chats b
       WHERE b.conversation_id = cp.conversation_id AND b.removed_at IS NULL)
     LIMIT 2`,
    [input.workspaceId, input.identity.threadId],
  );
  return rows.length === 1 ? rows[0]! : null;
}

async function verifiedEverywhere(camp: Camp, workRoot: string | undefined) {
  const roots = [...new Set([camp.root_path, workRoot ?? camp.root_path])];
  const [own = [], ...others] = await Promise.all(roots.map((root) => verifyCamp(root)));
  return own.filter((fact) =>
    others.every((facts) =>
      facts.some((same) => same.kind === fact.kind && same.fingerprint === fact.fingerprint),
    ),
  );
}

async function readCampMemory(db: Db, input: RunInput): Promise<CampMemoryBrief | null> {
  const camp = await onlyCamp(db, input);
  if (!camp) return null;
  await adoptKeptLessons(db, input.workspaceId, camp);
  const rows = (await campLineRows(db, camp.id)).filter((row) => !looksSecret(row.body));
  const facts = rows.some((row) => row.lesson_kind)
    ? await verifiedEverywhere(camp, input.projectRoots[0]).catch(() => [])
    : [];
  const sent = rows.filter((row) => verifiedBy(row, facts));
  if (sent.length === 0) return null;
  return {
    campId: camp.id,
    name: camp.name,
    lines: sent.map((row) => ({ section: row.section, text: row.body })),
    kinds: sent.flatMap((row) => (row.lesson_kind ? [row.lesson_kind] : [])),
  };
}

export async function campMemoryFor(db: Db, input: RunInput): Promise<CampMemoryBrief | null> {
  if (input.assistant) return null;
  return readCampMemory(db, input).catch((error: unknown) => {
    console.error('Could not read a camp briefing; this turn runs without it', error);
    return null;
  });
}
