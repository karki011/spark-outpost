import {
  aboveParentMode,
  agentModes,
  isGatedProvider,
  modePosture,
  workflowSchema,
  type ModePosture,
} from '@spark-outpost/contracts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import type { CrewProblem } from './crew-edit-plan.ts';

interface NamedMode {
  provider: string | undefined;
  mode: string;
}

function modesIn(text: string | null): NamedMode[] {
  if (text === null) return [];
  const parsed = workflowSchema.safeParse(JSON.parse(text));
  return parsed.success ? agentModes(parsed.data) : [];
}

const keyOf = (named: NamedMode) => `${named.provider ?? ''}:${named.mode}`;

export function newModes(before: string | null, after: string | null): NamedMode[] {
  const had = new Set(modesIn(before).map(keyOf));
  const added = modesIn(after).filter((named) => !had.has(keyOf(named)));
  return [...new Map(added.map((named) => [keyOf(named), named])).values()];
}

function postureOf(named: NamedMode): ModePosture {
  return modePosture(named.provider ?? null, named.mode);
}

export function modeCapProblems(modes: readonly NamedMode[], own: ModePosture): CrewProblem[] {
  return modes
    .filter((named) => aboveParentMode(own, postureOf(named)))
    .map((named) => ({
      path: 'agent',
      text: `The mode ${named.mode} is above your own, so you can't propose it. Leave the mode out, or ask the user to set it on the Sparks page.`,
    }));
}

async function labelOf(db: Queryable, workspaceId: string, named: NamedMode): Promise<string> {
  if (!named.provider || !isGatedProvider(named.provider)) return named.mode;
  const capabilities = await getCapabilities(db, workspaceId, named.provider).catch(() => null);
  return capabilities?.modes.find((mode) => mode.id === named.mode)?.label ?? named.mode;
}

export async function raisedModeLabels(
  db: Queryable,
  workspaceId: string,
  modes: readonly NamedMode[],
): Promise<string[]> {
  const raised = modes.filter((named) => aboveParentMode('asks', postureOf(named)));
  const labels = await Promise.all(raised.map((named) => labelOf(db, workspaceId, named)));
  return [...new Set(labels)];
}
