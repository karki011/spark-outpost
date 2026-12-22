import { z } from 'zod';

const textField = z.string().max(2000);
const argsField = z.array(z.string().max(4096)).max(64).optional();
const envField = z.record(z.string().max(128), z.string().max(8192)).optional();

export const acpRegistryBinarySchema = z.object({
  archive: z.string().max(2000),
  sha256: z.string().max(128).optional(),
  cmd: z.string().min(1).max(1000),
  args: argsField,
  env: envField,
});

export const acpRegistryPackageSchema = z.object({
  package: z.string().min(1).max(400),
  args: argsField,
  env: envField,
});

export const acpRegistryEntrySchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  version: z.string().min(1).max(100),
  description: textField.optional(),
  website: textField.optional(),
  repository: textField.optional(),
  authors: z.array(z.string().max(200)).max(20).optional(),
  license: z.string().max(200).optional(),
  license_url: textField.optional(),
  icon: textField.optional(),
  distribution: z.object({
    binary: z.record(z.string().max(60), acpRegistryBinarySchema).optional(),
    npx: acpRegistryPackageSchema.optional(),
    uvx: acpRegistryPackageSchema.optional(),
  }),
});
export type AcpRegistryEntry = z.infer<typeof acpRegistryEntrySchema>;

export const acpRegistryIndexSchema = z.object({
  version: z.string().max(40),
  agents: z.array(z.unknown()).max(2000),
});

export const foundAgentSchema = z.object({
  registryId: z.string(),
  name: z.string(),
  maker: z.string().nullable(),
  version: z.string(),
  path: z.string(),
  args: z.array(z.string()),
  env: z.record(z.string(), z.string()),
  docs: z.string().nullable(),
});
export type FoundAgent = z.infer<typeof foundAgentSchema>;

export const foundAgentListSchema = z.object({
  agents: z.array(foundAgentSchema),
  registry: z.enum(['ok', 'unavailable']),
});
export type FoundAgentList = z.infer<typeof foundAgentListSchema>;
