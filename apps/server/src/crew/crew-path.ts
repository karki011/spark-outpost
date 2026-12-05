import type { SparkActionName } from '@spark-outpost/contracts';
import type { RunObservations } from '../observations/run-observations.ts';
import type { Queryable } from '../persistence/db.ts';
import { runFromDevice } from '../remote/run-mark.ts';
import { remoteAccess } from '../remote/store.ts';
import {
  actionFacts,
  actionPath,
  userWroteTurn,
  type ActionPath,
} from '../spark-mcp/actions/action-policy.ts';

const CREW_READ_TOOLS = ['spark_sparks', 'spark_crew', 'spark_docs'];
const CREW_READS = new Set(CREW_READ_TOOLS.map((tool) => `private work data (${tool})`));

export function untrustedReads(labels: readonly string[]): string[] {
  return labels.filter((label) => !CREW_READS.has(label));
}

export interface CrewPathFacts {
  modePath: ActionPath;
  fullAccess: boolean;
  userWrote: boolean;
  untrusted: readonly string[] | null;
  deviceWithoutSettings: boolean;
}

export function crewPath(facts: CrewPathFacts): ActionPath {
  if (facts.deviceWithoutSettings) return 'confirm';
  if (facts.fullAccess) return 'perform';
  if (facts.untrusted === null || facts.untrusted.length > 0) return 'confirm';
  if (!facts.userWrote) return 'confirm';
  return facts.modePath;
}

export interface CrewDecision {
  path: ActionPath;
  observed: string[];
}

async function deviceWithoutSettings(db: Queryable, runId: string): Promise<boolean> {
  if (!(await runFromDevice(db, runId))) return false;
  const { rows } = await db.query<{ workspace: string }>(
    `SELECT c.workspace_id AS workspace FROM runs r
     JOIN conversations c ON c.id = r.conversation_id WHERE r.id = $1`,
    [runId],
  );
  if (!rows[0]) return true;
  return !(await remoteAccess(db, rows[0].workspace)).switches.settings;
}

export async function crewDecision(
  db: Queryable,
  runId: string,
  observations: RunObservations | undefined,
  action: SparkActionName,
  changes = true,
): Promise<CrewDecision> {
  const [facts, userWrote, locked] = await Promise.all([
    actionFacts(db, runId, action),
    userWroteTurn(db, runId),
    changes ? deviceWithoutSettings(db, runId) : false,
  ]);
  const labels = observations ? await observations.completeLabels() : null;
  const untrusted = labels === null ? null : untrustedReads(labels);
  return {
    path: crewPath({
      modePath: actionPath(facts),
      fullAccess: facts.posture === 'full_access',
      userWrote,
      untrusted,
      deviceWithoutSettings: locked,
    }),
    observed: untrusted ?? [],
  };
}
