import type { ProviderOutput } from '../../providers/provider.ts';
import { objectFields } from './object-fields.ts';

export interface PromptUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cachedReadTokens: number | null;
  cachedWriteTokens: number | null;
  thoughtTokens: number | null;
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null;
}

export function promptResponseUsage(response: unknown): PromptUsage | null {
  const usage = objectFields(response).usage;
  if (usage === null || typeof usage !== 'object') return null;
  const fields = objectFields(usage);
  return {
    inputTokens: count(fields.inputTokens),
    outputTokens: count(fields.outputTokens),
    totalTokens: count(fields.totalTokens),
    cachedReadTokens: count(fields.cachedReadTokens),
    cachedWriteTokens: count(fields.cachedWriteTokens),
    thoughtTokens: count(fields.thoughtTokens),
  };
}

export function promptTokens(usage: PromptUsage | null): ProviderOutput[] {
  if (!usage) return [];
  const { inputTokens: input, outputTokens: output } = usage;
  if (input === null || output === null) return [];
  return [
    {
      kind: 'tokens',
      tokens: {
        input,
        output,
        total: usage.totalTokens ?? input + output,
        cachedRead: usage.cachedReadTokens,
        cachedWrite: usage.cachedWriteTokens,
        thought: usage.thoughtTokens,
      },
    },
  ];
}
