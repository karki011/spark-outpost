import type { ThreadPiece } from '@spark-outpost/contracts';
import { resolveChatSettingsOf } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { suggestionsById } from '../persistence/thread-suggestions.ts';
import { AGENT_DEFAULT_CHOICE, type PlanFacts } from './plan.ts';

type Choice = Pick<ThreadPiece, 'agent' | 'model' | 'effort'>;
type Piece = Choice & Pick<ThreadPiece, 'suggestion'>;

function choiceFor(
  settings: { provider: string | null; model: string | null; effort: string | null } | undefined,
  agents: PlanFacts['agents'],
): Choice {
  const agent = agents.find((entry) => entry.id === settings?.provider);
  if (!settings || !agent) return {};
  const { model, effort } = settings;
  const offered = model !== null && agent.models.some((entry) => entry.id === model);
  const effortOffered = effort !== null && agent.efforts.includes(effort);
  return {
    agent: agent.id,
    model: offered ? model : AGENT_DEFAULT_CHOICE,
    effort: effortOffered ? effort : AGENT_DEFAULT_CHOICE,
  };
}

function choosesNothing(piece: Piece): boolean {
  return piece.agent === undefined && piece.model === undefined && piece.effort === undefined;
}

export async function withSuggesterChoices<T extends Piece>(
  db: Queryable,
  workspaceId: string,
  pieces: readonly T[],
  agents: PlanFacts['agents'],
): Promise<T[]> {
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
    return chat ? { ...piece, ...choiceFor(settings.get(chat), agents) } : piece;
  });
}
