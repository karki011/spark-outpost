import { z } from 'zod';
import { customAgentTestSchema } from './custom-agents.ts';
import { REMOTE_SPARK_ICON_MAX_BYTES } from './remote-sparks.ts';

export const httpsLinkSchema = z.url({ protocol: /^https$/ }).max(2000);

export const agentRegistryIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$/);
export const agentVersionSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,99}$/);
export function sameAgentVersion(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export const agentSha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const agentInstallMethodSchema = z.enum(['download', 'npx', 'uvx']);
export type AgentInstallMethod = z.infer<typeof agentInstallMethodSchema>;

export const agentRefusalCodeSchema = z.enum([
  'no_checksum',
  'no_mac_build',
  'other_chip',
  'needs_npx',
  'needs_uvx',
  'checksum_changed',
  'bad_entry',
  'not_available_here',
]);
export type AgentRefusalCode = z.infer<typeof agentRefusalCodeSchema>;

export const agentRefusalSchema = z.object({
  code: agentRefusalCodeSchema,
  link: httpsLinkSchema.nullable(),
});
export type AgentRefusal = z.infer<typeof agentRefusalSchema>;

interface RefusalWords {
  label: string;
  detail: string;
}

const REFUSAL_WORDS: Record<AgentRefusalCode, RefusalWords> = {
  no_checksum: {
    label: 'No checksum',
    detail:
      'The registry lists no checksum for this download, so Spark can’t check it. Install it from its maker, then add it by its command.',
  },
  no_mac_build: { label: 'No Mac version', detail: 'The registry lists no build for macOS.' },
  other_chip: {
    label: 'Not for this Mac’s chip',
    detail: 'The registry lists a Mac build, but not for this Mac’s chip.',
  },
  needs_npx: {
    label: 'Needs Node.js (npx)',
    detail:
      'It runs with npx, which Spark didn’t find in your PATH. Install Node.js, then look again. If Spark still can’t find it, restart Spark.',
  },
  needs_uvx: {
    label: 'Needs uv (uvx)',
    detail:
      'It runs with uvx, which Spark didn’t find in your PATH. Install uv, then look again. If Spark still can’t find it, restart Spark.',
  },
  checksum_changed: {
    label: 'Checksum changed',
    detail:
      'The registry now lists a different checksum for a version Spark already installed, so Spark won’t install it.',
  },
  bad_entry: {
    label: 'Can’t be installed',
    detail: 'Spark can’t use the way the registry describes this agent.',
  },
  not_available_here: {
    label: 'Only on a Mac',
    detail: 'Spark installs agents only in the Mac app.',
  },
};

export function agentRefusalWords(code: AgentRefusalCode): RefusalWords {
  return REFUSAL_WORDS[code];
}

const PROGRAM_REFUSALS: Record<'npx' | 'uvx', AgentRefusal> = {
  npx: { code: 'needs_npx', link: 'https://nodejs.org/en/download' },
  uvx: { code: 'needs_uvx', link: 'https://docs.astral.sh/uv/getting-started/installation/' },
};

export function missingProgramRefusal(program: 'npx' | 'uvx'): AgentRefusal {
  return PROGRAM_REFUSALS[program];
}

export const registryAgentSchema = z.object({
  registryId: z.string(),
  name: z.string(),
  maker: z.string().nullable(),
  version: z.string(),
  description: z.string().nullable(),
  license: z.string().nullable(),
  link: httpsLinkSchema.nullable(),
  hasIcon: z.boolean(),
  method: agentInstallMethodSchema.nullable(),
  refusal: agentRefusalSchema.nullable(),
  installed: z
    .object({
      agentId: z.uuid(),
      version: z.string(),
      updateAvailable: z.string().nullable(),
    })
    .nullable(),
});
export type RegistryAgent = z.infer<typeof registryAgentSchema>;

export const registryAgentListSchema = z.object({
  state: z.enum(['ok', 'stale', 'unavailable', 'unsupported']),
  fetchedAt: z.string().nullable(),
  agents: z.array(registryAgentSchema),
});
export type RegistryAgentList = z.infer<typeof registryAgentListSchema>;

export const registryIconSchema = z.object({
  type: z.enum(['image/svg+xml', 'image/png']),
  data: z.string().max(400_000),
});
export type RegistryIcon = z.infer<typeof registryIconSchema>;

export const agentInstallPreviewSchema = z.object({
  registryId: z.string(),
  name: z.string(),
  maker: z.string().nullable(),
  version: z.string(),
  method: agentInstallMethodSchema.nullable(),
  refusal: agentRefusalSchema.nullable(),
  address: httpsLinkSchema.nullable(),
  host: z.string().nullable(),
  sizeBytes: z.number().int().positive().nullable(),
  sha256: agentSha256Schema.nullable(),
  package: z.string().nullable(),
  savedIn: z.string().nullable(),
  runs: z.array(z.string()),
  env: z.record(z.string(), z.string()),
  license: z.string().nullable(),
  licenseLink: httpsLinkSchema.nullable(),
  link: httpsLinkSchema.nullable(),
  signingTeam: z.string().nullable(),
  confirm: agentSha256Schema.nullable(),
});
export type AgentInstallPreview = z.infer<typeof agentInstallPreviewSchema>;

export const confirmedAgentSchema = z.object({ confirm: agentSha256Schema });
export type ConfirmedAgent = z.infer<typeof confirmedAgentSchema>;

export const startAgentInstallRequestSchema = confirmedAgentSchema.extend({
  icon: z
    .base64()
    .min(1)
    .max(Math.ceil(REMOTE_SPARK_ICON_MAX_BYTES / 3) * 4)
    .nullable(),
});
export type StartAgentInstallRequest = z.infer<typeof startAgentInstallRequestSchema>;

export const agentInstallKindSchema = z.enum(['install', 'update', 'reinstall']);
export type AgentInstallKind = z.infer<typeof agentInstallKindSchema>;

export const agentInstallStateSchema = z.enum([
  'starting',
  'downloading',
  'checking',
  'unpacking',
  'testing',
  'done',
  'failed',
  'cancelled',
]);
export type AgentInstallState = z.infer<typeof agentInstallStateSchema>;

export const agentInstallStepSchema = z.enum([
  'starting',
  'downloading',
  'checking',
  'unpacking',
  'testing',
]);
export type AgentInstallStep = z.infer<typeof agentInstallStepSchema>;

export function agentInstallActive(state: AgentInstallState): boolean {
  return agentInstallStepSchema.safeParse(state).success;
}

export const agentInstallReasonSchema = z.enum([
  'offline',
  'refused_address',
  'server_error',
  'too_large',
  'no_space',
  'wrong_size',
  'wrong_checksum',
  'bad_archive',
  'unsafe_archive',
  'command_missing',
  'program_missing',
  'test_failed',
  'interrupted',
  'unexpected',
]);
export type AgentInstallReason = z.infer<typeof agentInstallReasonSchema>;

export const agentInstallFailureSchema = z.object({
  step: agentInstallStepSchema,
  reason: agentInstallReasonSchema,
  message: z.string().max(2000),
});
export type AgentInstallFailure = z.infer<typeof agentInstallFailureSchema>;

export const agentInstallSchema = z.object({
  id: z.uuid(),
  kind: agentInstallKindSchema,
  registryId: z.string(),
  name: z.string(),
  version: z.string(),
  method: agentInstallMethodSchema,
  agentId: z.uuid().nullable(),
  state: agentInstallStateSchema,
  receivedBytes: z.number().int().nonnegative(),
  totalBytes: z.number().int().positive().nullable(),
  failure: agentInstallFailureSchema.nullable(),
  test: customAgentTestSchema.nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type AgentInstall = z.infer<typeof agentInstallSchema>;

export const agentInstallListSchema = z.object({ installs: z.array(agentInstallSchema) });
export type AgentInstallList = z.infer<typeof agentInstallListSchema>;

export const agentUpdateNoteSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('refused'), version: z.string(), refusal: agentRefusalSchema }),
  z.object({ kind: z.literal('unlisted') }),
]);
export type AgentUpdateNote = z.infer<typeof agentUpdateNoteSchema>;

export const installedAgentSchema = z.object({
  agentId: z.uuid(),
  registryId: z.string(),
  name: z.string(),
  maker: z.string().nullable(),
  method: agentInstallMethodSchema,
  version: z.string(),
  state: z.enum(['ready', 'missing_file', 'missing_program']),
  updateAvailable: z.string().nullable(),
  updateNote: agentUpdateNoteSchema.nullable(),
  checkedAt: z.string().nullable(),
  signingTeam: z.string().nullable(),
  link: httpsLinkSchema.nullable(),
});
export type InstalledAgent = z.infer<typeof installedAgentSchema>;

export const installedAgentListSchema = z.object({ agents: z.array(installedAgentSchema) });
export type InstalledAgentList = z.infer<typeof installedAgentListSchema>;

export function customAgentIconPath(agentId: string, iconVersion: string): string {
  return `/api/custom-agents/${agentId}/icon?v=${iconVersion}`;
}
