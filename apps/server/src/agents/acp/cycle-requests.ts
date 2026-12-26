import type { Usage } from '@agentclientprotocol/sdk/unstable';
import type { RequestUsage } from '../../providers/provider.ts';

type PromptSize = Pick<RequestUsage, 'input' | 'cachedRead' | 'cachedWrite'>;

const promptSize = ({ input, cachedRead, cachedWrite }: PromptSize) =>
  input + cachedRead + cachedWrite;

export function requestsBeforePrompt(
  requests: readonly RequestUsage[],
  answered: Usage | null | undefined,
): RequestUsage[] {
  let left = answered
    ? promptSize({
        input: answered.inputTokens ?? 0,
        cachedRead: answered.cachedReadTokens ?? 0,
        cachedWrite: answered.cachedWriteTokens ?? 0,
      })
    : 0;
  const before = [...requests];
  while (before.length > 0) {
    left -= promptSize(before.at(-1)!);
    if (left < 0) break;
    before.pop();
  }
  return before;
}
