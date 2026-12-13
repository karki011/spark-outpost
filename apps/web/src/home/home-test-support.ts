import type { ConversationSummary } from '@spark-outpost/contracts';
import { uuid } from '../sparks-page/spark-test-support.ts';

export const QUICK = { allow: 'allow', deny: 'deny', payloadHash: 'sha256:abc' };

export function waitingChat(
  n: number,
  title: string,
  overrides: Partial<ConversationSummary> = {},
): ConversationSummary {
  return {
    id: uuid(5000 + n),
    title,
    needsInput: true,
    archivedAt: null,
    projectIds: [],
    updatedAt: '2026-12-13T10:00:00.000Z',
    latestRun: { id: uuid(6000 + n), status: 'awaiting_approval', error: null, step: null },
    attention: {
      kind: 'permission',
      title: 'run pnpm deploy',
      agentName: null,
      provider: 'claude',
      approvalId: uuid(7000 + n),
      quick: QUICK,
    },
    ...overrides,
  } as ConversationSummary;
}

export function questionChat(n: number, title: string): ConversationSummary {
  const chat = waitingChat(n, title);
  return {
    ...chat,
    attention: { ...chat.attention!, kind: 'input', quick: undefined },
  } as ConversationSummary;
}
