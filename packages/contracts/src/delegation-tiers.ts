import { z } from 'zod';

export const DELEGATION_TIERS = ['light', 'medium', 'heavy'] as const;
export const delegationTierSchema = z.enum(DELEGATION_TIERS);
export type DelegationTier = z.infer<typeof delegationTierSchema>;

export const DELEGATION_TIER_LABELS: Readonly<Record<DelegationTier, string>> = {
  light: 'Light',
  medium: 'Medium',
  heavy: 'Heavy',
};

export const DELEGATION_TIER_USES: Readonly<Record<DelegationTier, string>> = {
  light: 'Searching, listing and running checks',
  medium: 'Routine edits with the decisions already made',
  heavy: 'Hard problems and the final review',
};

export const delegationRouteSchema = z.object({
  tier: delegationTierSchema,
  purpose: z.enum(['check', 'implementation', 'review', 'design']),
  reason: z.string().max(600),
  automatic: z.boolean(),
});
export type DelegationRoute = z.infer<typeof delegationRouteSchema>;

export const delegationModelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  cardId: z.string().nullable(),
});
export type DelegationModel = z.infer<typeof delegationModelSchema>;

export const delegationSlotSchema = z.object({
  tier: delegationTierSchema,
  chosen: z.string().nullable(),
  suggested: z.string().nullable(),
  model: delegationModelSchema.nullable(),
});
export type DelegationSlot = z.infer<typeof delegationSlotSchema>;

export const providerDelegationSchema = z.object({
  slots: z.array(delegationSlotSchema),
  options: z.array(delegationModelSchema),
});
export type ProviderDelegation = z.infer<typeof providerDelegationSchema>;

export const delegationTierUpdateSchema = z.object({
  tier: delegationTierSchema,
  model: z.string().min(1).max(200).nullable(),
});
export type DelegationTierUpdate = z.infer<typeof delegationTierUpdateSchema>;
