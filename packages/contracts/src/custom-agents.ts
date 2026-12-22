import { z } from 'zod';

export const CUSTOM_AGENT_NAME_MAX = 60;
export const CUSTOM_AGENT_ARGS_MAX = 64;
export const CUSTOM_AGENT_ENV_MAX = 64;
const COMMAND_MAX = 4096;
const ARG_MAX = 4096;
const ENV_VALUE_MAX = 8192;

export const customAgentSourceSchema = z.enum(['registry', 'command']);
export type CustomAgentSource = z.infer<typeof customAgentSourceSchema>;

export const customAgentEnvNameSchema = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, 'Use letters, digits and underscores.');

const choiceSchema = z.object({ id: z.string().min(1).max(200), label: z.string().max(200) });

export const customAgentAuthMethodSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(200),
  type: z.enum(['agent', 'terminal']),
  args: z.array(z.string().max(4096)).max(32).optional(),
  env: z.record(z.string().max(128), z.string().max(8192)).optional(),
});
export type CustomAgentAuthMethod = z.infer<typeof customAgentAuthMethodSchema>;

export const customAgentProbeSchema = z.object({
  models: z.array(choiceSchema).max(200),
  modes: z.array(choiceSchema).max(50),
  efforts: z.array(choiceSchema).max(50),
  auth: z.array(customAgentAuthMethodSchema).max(20),
  current: z.object({
    model: z.string().nullable(),
    mode: z.string().nullable(),
    effort: z.string().nullable(),
  }),
  capturedAt: z.string(),
});
export type CustomAgentProbe = z.infer<typeof customAgentProbeSchema>;

export const customAgentDefaultsSchema = z.object({
  model: z.string().min(1).max(200).nullable(),
  mode: z.string().min(1).max(200).nullable(),
  effort: z.string().min(1).max(40).nullable(),
});
export type CustomAgentDefaults = z.infer<typeof customAgentDefaultsSchema>;

export const customAgentTestProblemSchema = z.enum([
  'not_found',
  'cannot_run',
  'not_acp',
  'needs_sign_in',
  'failed',
]);
export type CustomAgentTestProblem = z.infer<typeof customAgentTestProblemSchema>;

export const customAgentTestSchema = z.object({
  problem: customAgentTestProblemSchema.nullable(),
  message: z.string().max(4000),
});
export type CustomAgentTest = z.infer<typeof customAgentTestSchema>;

export const customAgentSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(CUSTOM_AGENT_NAME_MAX),
  source: customAgentSourceSchema,
  registryId: z.string().nullable(),
  version: z.string().nullable(),
  sha256: z.string().nullable(),
  command: z.string().min(1).max(COMMAND_MAX),
  args: z.array(z.string().max(ARG_MAX)).max(CUSTOM_AGENT_ARGS_MAX),
  env: z.record(customAgentEnvNameSchema, z.string().max(ENV_VALUE_MAX)),
  secretEnvKeys: z.array(customAgentEnvNameSchema).max(CUSTOM_AGENT_ENV_MAX),
  iconVersion: z.string().nullable(),
  installFolder: z.string().nullable(),
  probe: customAgentProbeSchema.nullable(),
  lastTest: customAgentTestSchema.nullable(),
  updateAvailable: z.string().nullable(),
  defaults: customAgentDefaultsSchema,
  trustProjectFolders: z.boolean(),
  knowsFolderTrust: z.boolean(),
});
export type CustomAgent = z.infer<typeof customAgentSchema>;

export function reportedNoChoices(probe: CustomAgentProbe): boolean {
  const lists = [probe.models, probe.modes, probe.efforts];
  return lists.every((list) => list.length === 0) && probe.current.model === null;
}

export function customAgentReady(agent: Pick<CustomAgent, 'probe' | 'lastTest'>): boolean {
  const { probe, lastTest } = agent;
  if (!probe) return false;
  return lastTest?.problem === null || !reportedNoChoices(probe);
}

export const customAgentListSchema = z.object({ agents: z.array(customAgentSchema) });
export type CustomAgentList = z.infer<typeof customAgentListSchema>;

const envInputSchema = z
  .record(customAgentEnvNameSchema, z.string().max(ENV_VALUE_MAX).nullable())
  .refine((env) => Object.keys(env).length <= CUSTOM_AGENT_ENV_MAX, 'Too many variables.');

const commandFields = {
  name: z.string().trim().min(1).max(CUSTOM_AGENT_NAME_MAX),
  command: z.string().trim().min(1).max(COMMAND_MAX),
  args: z.array(z.string().max(ARG_MAX)).max(CUSTOM_AGENT_ARGS_MAX),
  env: envInputSchema,
};

export const createCustomAgentRequestSchema = z.object({
  ...commandFields,
  args: commandFields.args.default([]),
  env: commandFields.env.default({}),
});
export type CreateCustomAgentRequest = z.infer<typeof createCustomAgentRequestSchema>;

export const updateCustomAgentRequestSchema = z
  .object({
    ...commandFields,
    defaults: customAgentDefaultsSchema,
    trustProjectFolders: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to change.');
export type UpdateCustomAgentRequest = z.infer<typeof updateCustomAgentRequestSchema>;

export const customAgentTestResultSchema = z.object({
  ok: z.boolean(),
  problem: customAgentTestProblemSchema.nullable(),
  message: z.string(),
  agent: customAgentSchema,
});
export type CustomAgentTestResult = z.infer<typeof customAgentTestResultSchema>;

export const customAgentSignInRequestSchema = z.object({ methodId: z.string().min(1).max(200) });
