import { z } from 'zod';
import {
  agentModeOptionSchema,
  configOptionInfoSchema,
  configValuesSchema,
} from './agent-modes.ts';
import { involvementLevelSchema } from './involvement-levels.ts';
import { modelAvailabilitySchema, modelRefSchema, providerAccessSchema } from './model-access.ts';
import { campMoveKindSchema } from './camp-moves.ts';
import { CONVERSATION_PROJECTS_MAX } from './projects.ts';
import { providerIdSchema } from './setup.ts';

export const capabilityOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().nullable(),
  legacy: z.string().min(1).max(40).optional(),
});
export type CapabilityOption = z.infer<typeof capabilityOptionSchema>;

const isoDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const modelFactsSchema = z.object({
  efforts: z.array(z.string().min(1).max(40)).max(20).optional(),
  defaultEffort: z.string().min(1).max(40).nullable().optional(),
  retiresOn: isoDaySchema.nullable().optional(),
  successor: z.string().min(1).max(200).nullable().optional(),
  fast: z.boolean().optional(),
});
export type ModelFacts = z.infer<typeof modelFactsSchema>;

export const modelFactsMapSchema = z.record(z.string(), modelFactsSchema);
export type ModelFactsMap = z.infer<typeof modelFactsMapSchema>;

export const modelOptionSchema = capabilityOptionSchema.extend({
  retiresNotBefore: z.string().nullable().optional(),
  retired: z.boolean().optional(),
  efforts: z.array(z.string()).optional(),
  defaultEffort: z.string().nullable().optional(),
  fast: z.boolean().optional(),
  cardIds: z.array(z.string()).optional(),
  availability: modelAvailabilitySchema.optional(),
  switchTo: modelRefSchema.nullable().optional(),
});
export type ModelOption = z.infer<typeof modelOptionSchema>;

export function shortModelLabel(label: string): string {
  return label.replace(/\s*\(.*\)\s*$/, '').trim() || label;
}

export const AGENT_DEFAULT_MODEL = 'default';

export function savedModel(model: string | null | undefined): string | null {
  return !model || model === AGENT_DEFAULT_MODEL ? null : model;
}

export function unpinnedModel(
  capabilities: {
    models: readonly Pick<ModelOption, 'id' | 'availability'>[];
    defaultModel: string | null;
  } | null,
): string | null {
  const offersDefault = capabilities?.models.some(
    (option) => option.id === AGENT_DEFAULT_MODEL && option.availability !== 'unusable',
  );
  return offersDefault ? AGENT_DEFAULT_MODEL : (capabilities?.defaultModel ?? null);
}

export function shownModelName(option: Pick<ModelOption, 'id' | 'label' | 'description'>): string {
  const described = option.description?.split('·')[0]?.trim();
  if (option.id === AGENT_DEFAULT_MODEL && described) return shortModelLabel(described);
  return shortModelLabel(option.label);
}

export const RETIRING_WITHIN_DAYS = 30;
const DAY_MS = 86_400_000;

export type RetirementState = 'retiring' | 'retired';

type Retiree = Pick<ModelOption, 'retiresNotBefore' | 'retired'>;

export function retirementState(model: Retiree, now: Date): RetirementState | null {
  if (model.retired) return 'retired';
  if (!model.retiresNotBefore) return null;
  const left = Date.parse(`${model.retiresNotBefore}T00:00:00Z`) - now.getTime();
  if (left <= -DAY_MS) return 'retired';
  return left <= RETIRING_WITHIN_DAYS * DAY_MS ? 'retiring' : null;
}

export function isRetiring(model: Retiree, now: Date): boolean {
  return retirementState(model, now) !== null;
}

export const providerCapabilitiesSchema = z.object({
  provider: providerIdSchema,
  models: z.array(modelOptionSchema),
  efforts: z.array(capabilityOptionSchema),
  defaultModel: z.string().nullable(),
  agentDefaultModel: z.string().nullable().optional(),
  runsUnlistedModels: z.boolean().optional(),
  modes: z.array(agentModeOptionSchema).default([]),
  defaultMode: z.string().nullable().default(null),
  options: z.array(configOptionInfoSchema).default([]),
  capturedAt: z.string(),
  access: providerAccessSchema.nullable().optional(),
});
export type ProviderCapabilities = z.infer<typeof providerCapabilitiesSchema>;

export const chatSettingsSchema = z.object({
  provider: providerIdSchema.nullable(),
  acpAgentId: z.uuid().nullable().optional(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  savedEffort: z.string().nullable().optional(),
  fast: z.boolean().optional(),
  permission: z.string().nullable(),
  agentMode: z.string().nullable().default(null),
  level: involvementLevelSchema.nullable(),
  options: configValuesSchema.default({}),
});
export type ChatSettings = z.infer<typeof chatSettingsSchema>;

export const updateChatSettingsRequestSchema = z
  .object({
    provider: providerIdSchema,
    acpAgentId: z.uuid().nullable(),
    model: z.string().min(1).max(200).nullable(),
    effort: z.string().min(1).max(40).nullable(),
    fast: z.boolean(),
    agentMode: z.string().min(1).max(200).nullable(),
    level: involvementLevelSchema.nullable(),
    options: configValuesSchema,
    projectIds: z
      .array(z.uuid())
      .max(CONVERSATION_PROJECTS_MAX)
      .refine((ids) => new Set(ids).size === ids.length, 'List each camp once.'),
    move: campMoveKindSchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one setting to change.');
export type UpdateChatSettingsRequest = z.infer<typeof updateChatSettingsRequestSchema>;
