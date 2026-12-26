import type { Usage } from '@agentclientprotocol/sdk/unstable';
import { z } from 'zod';
import type { ProviderOutput } from '../../providers/provider.ts';
import { objectFields } from './object-fields.ts';

const tokenCount = z
  .number()
  .nullish()
  .transform((value) => value ?? null);
const promptUsageSchema = z.object({
  totalTokens: z.number(),
  inputTokens: tokenCount,
  outputTokens: tokenCount,
  thoughtTokens: tokenCount,
  cachedReadTokens: tokenCount,
  cachedWriteTokens: tokenCount,
});

export function promptResponseUsage(response: unknown): Usage | null {
  const parsed = promptUsageSchema.safeParse(objectFields(response).usage);
  return parsed.success ? parsed.data : null;
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null;
}

export function promptTokens(usage: Usage | null | undefined): ProviderOutput[] {
  if (!usage) return [];
  const input = count(usage.inputTokens);
  const output = count(usage.outputTokens);
  if (input === null || output === null) return [];
  return [
    {
      kind: 'tokens',
      tokens: {
        input,
        output,
        total: count(usage.totalTokens) ?? input + output,
        cachedRead: count(usage.cachedReadTokens),
        cachedWrite: count(usage.cachedWriteTokens),
        thought: count(usage.thoughtTokens),
      },
    },
  ];
}
