import { AGENT_DEFAULT_MODEL } from '@spark-outpost/contracts';
import { resolveChatSettingsOf } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { suggestionsById } from '../persistence/thread-suggestions.ts';
import type { PlanFacts, PlanPiece } from './plan.ts';

type Choice = Pick<PlanPiece, 'agent' | 'model' | 'effort'>;
type Piece = Partial<Choice> & Pick<PlanPiece, 'suggestion' | 'tier'>;

interface SuggesterSettings {
  provider: string | null;
  model: string | null;
  effort: string | null;
}

function kept(value: string | null, offered: readonly string[]): string | null {
  if (value === null) return null;
  return offered.length === 0 || offered.includes(value) ? value : null;
}

function keptModel(value: string | null, offered: readonly string[]): string | null {
  const agentDefault = offered.includes(AGENT_DEFAULT_MODEL) ? AGENT_DEFAULT_MODEL : null;
  return kept(value, offered) ?? agentDefault;
}

export function suggesterChoice(
  settings: SuggesterSettings | undefined,
  agents: PlanFacts['agents'],
): Choice {
  const agent = agents.find((entry) => entry.id === settings?.provider);
  if (!settings || !agent) return {};
  return {
    agent: agent.id,
    model: keptModel(
      settings.model,
      agent.models.map((entry) => entry.id),
    ),
    effort: kept(settings.effort, agent.efforts),
  };
}

function choosesNothing(piece: Piece): boolean {
  return (
    piece.tier === undefined &&
    piece.agent === undefined &&
    piece.model === undefined &&
    piece.effort === undefined
  );
}

export async function withSuggesterChoices<T extends Piece>(
  db: Queryable,
  workspaceId: string,
  pieces: readonly T[],
  agents: PlanFacts['agents'],
): Promise<(Omit<T, keyof Choice> & Choice)[]> {
  const ids = pieces.flatMap((piece) =>
    piece.suggestion && choosesNothing(piece) ? [piece.suggestion] : [],
  );
  if (ids.length === 0) return [...pieces];
  const from = new Map(
    (await suggestionsById(db, ids)).map((row) => [row.id, row.fromConversationId]),
  );
  const chats = [...from.values()].filter((id): id is string => id !== null);
  const settings = await resolveChatSettingsOf(db, workspaceId, chats);
  return pieces.map((piece) => {
    const chat = piece.suggestion && choosesNothing(piece) ? from.get(piece.suggestion) : null;
    return chat ? { ...piece, ...suggesterChoice(settings.get(chat), agents) } : piece;
  });
}
