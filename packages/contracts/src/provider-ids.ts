import { z } from 'zod';

export const providerIdSchema = z.enum(['claude', 'codex', 'zai', 'custom', 'acp']);
export type ProviderId = z.infer<typeof providerIdSchema>;

export const gatedProviderIdSchema = providerIdSchema.exclude(['acp']);
export type GatedProviderId = z.infer<typeof gatedProviderIdSchema>;

export function isGatedProvider(id: string | null | undefined): id is GatedProviderId {
  return gatedProviderIdSchema.safeParse(id).success;
}
