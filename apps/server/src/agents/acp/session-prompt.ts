import { createHash } from 'node:crypto';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import type { ProviderTurn } from '../../providers/provider.ts';
import type { AgentDefinition } from './agents.ts';
import { objectFields } from './object-fields.ts';

export const CHANGED_INSTRUCTIONS_HEADING =
  'These are your standing instructions as they are now. Your system prompt or developer message was written when this session started and can be out of date, also when it is shown again after a compaction. Wherever the two differ, such as the folder or the branch, only this version is true and it replaces the earlier one:';

export function keepsFirstPrompt(definition: Pick<AgentDefinition, 'cli' | 'repoStyle'>): boolean {
  return definition.cli === 'claude' || definition.repoStyle === 'codex';
}

export function sessionPromptText(request: acp.NewSessionRequest): string {
  const sent = request.systemPrompt?.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('\n\n');
  if (sent !== undefined) return sent;
  const appended = objectFields(objectFields(request._meta).systemPrompt).append;
  return typeof appended === 'string' ? appended : '';
}

export function sessionPromptHash(text: string): string | null {
  return text.trim() === '' ? null : createHash('sha256').update(text).digest('hex');
}

export function withChangedInstructions(
  turn: ProviderTurn,
  prompt: string,
  continued: boolean,
  keepsPrompt: boolean,
  compacted = false,
): ProviderTurn {
  const stored = turn.session?.resume;
  if (!keepsPrompt || !continued || !stored || turn.session?.skipsInstructionsNote) return turn;
  const hash = sessionPromptHash(prompt);
  if (hash === null || (stored.promptHash === hash && !compacted)) return turn;
  const note = `${CHANGED_INSTRUCTIONS_HEADING}\n\n${prompt}`;
  const turnPreamble = [note, turn.turnPreamble].filter(Boolean).join('\n\n');
  return { ...turn, turnPreamble };
}

export function carriesChangedInstructions(turn: ProviderTurn): boolean {
  return turn.turnPreamble?.includes(CHANGED_INSTRUCTIONS_HEADING) === true;
}
