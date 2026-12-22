import { z } from 'zod';
import {
  CUSTOM_AGENT_ARGS_MAX,
  agentRegistryIdSchema,
  agentSha256Schema,
  agentVersionSchema,
  customAgentEnvNameSchema,
  httpsLinkSchema,
} from '@spark-outpost/contracts';

const planFields = {
  registryId: agentRegistryIdSchema,
  name: z.string().min(1).max(200),
  maker: z.string().max(200).nullable(),
  version: agentVersionSchema,
  link: httpsLinkSchema.nullable(),
  args: z.array(z.string().max(4096)).max(CUSTOM_AGENT_ARGS_MAX),
  env: z.record(customAgentEnvNameSchema, z.string().max(8192)),
};

const downloadPlanSchema = z.object({
  ...planFields,
  method: z.literal('download'),
  platform: z.enum(['darwin-aarch64', 'darwin-x86_64']),
  address: httpsLinkSchema,
  sha256: agentSha256Schema,
  command: z.string().min(1).max(1000),
});
export type DownloadPlan = z.infer<typeof downloadPlanSchema>;

const packagePlanSchema = z.object({
  ...planFields,
  method: z.enum(['npx', 'uvx']),
  package: z.string().min(1).max(400),
});
export type PackagePlan = z.infer<typeof packagePlanSchema>;

export const installPlanSchema = z.discriminatedUnion('method', [
  downloadPlanSchema,
  packagePlanSchema,
]);
export type InstallPlan = z.infer<typeof installPlanSchema>;
