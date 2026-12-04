import { z } from 'zod';

export const HOSTED_KEY_MAX_LENGTH = 4096;
export const HOSTED_KEY_PATTERN = /^[\x21-\x7e]+$/;

export const hostedProviderIdSchema = z.enum(['claude', 'zai']);
export type HostedProviderId = z.infer<typeof hostedProviderIdSchema>;

export const HOSTED_PROVIDER_LABELS: Readonly<Record<HostedProviderId, string>> = {
  claude: 'Claude',
  zai: 'Z.ai',
};

export const hostedProviderStatusSchema = z.object({
  id: hostedProviderIdSchema,
  name: z.string(),
  keySet: z.boolean(),
  setBy: z.string().nullable(),
  setAt: z.string().nullable(),
});
export type HostedProviderStatus = z.infer<typeof hostedProviderStatusSchema>;

export const hostedProvidersSchema = z.object({
  providers: z.array(hostedProviderStatusSchema),
});
export type HostedProviders = z.infer<typeof hostedProvidersSchema>;

export const hostedProviderKeyRequestSchema = z.strictObject({
  key: z.string().trim().min(1).max(HOSTED_KEY_MAX_LENGTH).regex(HOSTED_KEY_PATTERN),
});
export type HostedProviderKeyRequest = z.infer<typeof hostedProviderKeyRequestSchema>;

export const hostedAgentModelSchema = z.object({
  id: z.string(),
  label: z.string(),
});

export const hostedAgentChoiceSchema = z.object({
  id: hostedProviderIdSchema,
  name: z.string(),
  models: z.array(hostedAgentModelSchema),
  defaultModel: z.string(),
});
export type HostedAgentChoice = z.infer<typeof hostedAgentChoiceSchema>;
