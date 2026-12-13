import { createHash } from 'node:crypto';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import type { ProviderTurn } from '../../providers/provider.ts';
import { commandFirstBlocks, type PromptOptions } from './conversation-prompt.ts';
import { objectFields } from './object-fields.ts';

export const CHANGED_INSTRUCTIONS_HEADING =
  'Your standing instructions changed after this session started, and your system prompt still shows the earlier version. Follow this version instead; it replaces the earlier one:';

export function sessionPromptText(request: acp.NewSessionRequest): string {
  const sent = request.systemPrompt?.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('\n\n');
  if (sent !== undefined) return sent;
  const appended = objectFields(objectFields(request._meta).systemPrompt).append;
  return typeof appended === 'string' ? appended : '';
}

export function sessionPromptHash(request: acp.NewSessionRequest): string | null {
  const text = sessionPromptText(request);
  return text.trim() === '' ? null : createHash('sha256').update(text).digest('hex');
}

export function withChangedInstructions(
  turn: ProviderTurn,
  request: acp.NewSessionRequest,
  continued: boolean,
  keepsFirstPrompt: boolean,
): ProviderTurn {
  const stored = turn.session?.resume;
  if (!keepsFirstPrompt || !continued || !stored) return turn;
  const hash = sessionPromptHash(request);
  if (hash === null || stored.promptHash === hash) return turn;
  const note = `${CHANGED_INSTRUCTIONS_HEADING}\n\n${sessionPromptText(request)}`;
  const turnPreamble = [note, turn.turnPreamble].filter(Boolean).join('\n\n');
  return { ...turn, turnPreamble };
}

export function changedInstructionsCommand(
  turn: ProviderTurn,
  command: string,
  options: PromptOptions = {},
): acp.ContentBlock[] | null {
  const preamble = turn.turnPreamble;
  if (!preamble?.includes(CHANGED_INSTRUCTIONS_HEADING)) return null;
  return commandFirstBlocks([], preamble, command, options);
}
