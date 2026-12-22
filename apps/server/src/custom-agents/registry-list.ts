import {
  httpsLinkSchema,
  type AcpRegistryEntry,
  type AgentInstallPreview,
  type InstalledAgent,
  type RegistryAgent,
  type RegistryAgentList,
} from '@spark-outpost/contracts';
import type { RegistryInstalledAgent } from '../persistence/registry-agents.ts';
import { displayPath } from '../projects/projects.ts';
import { isProgram } from './found-agents.ts';
import { confirmDigest } from './install/confirm-digest.ts';
import { isBuiltInAgent, vendorLink } from './install/decide.ts';
import { displayRuns } from './install/engine.ts';
import type {
  DecideInstall,
  InstallDecision,
  PackageProgram,
  PlanContext,
} from './install/engine-types.ts';
import type { RegistrySnapshot } from './registry.ts';

const EMAIL = /\s*<[^<>]*>\s*$/;

export function shownMaker(author: string | null | undefined): string | null {
  return author?.replace(EMAIL, '').trim() || null;
}

function httpsLink(value: string | undefined): string | null {
  return httpsLinkSchema.safeParse(value).data ?? null;
}

function installedMark(saved: RegistryInstalledAgent | undefined): RegistryAgent['installed'] {
  if (!saved) return null;
  const { agent, plan } = saved;
  return { agentId: agent.id, version: plan.version, updateAvailable: agent.updateAvailable };
}

function listed(
  entry: AcpRegistryEntry,
  decision: InstallDecision,
  saved: RegistryInstalledAgent | undefined,
): RegistryAgent {
  return {
    registryId: entry.id,
    name: entry.name,
    maker: shownMaker(entry.authors?.[0]),
    version: entry.version,
    description: entry.description ?? null,
    license: entry.license ?? null,
    link: vendorLink(entry),
    hasIcon: entry.icon !== undefined,
    method: decision.ok ? decision.plan.method : null,
    refusal: decision.ok ? null : decision.refusal,
    installed: installedMark(saved),
  };
}

export function registryAgentList(
  snapshot: RegistrySnapshot | null,
  agents: readonly RegistryInstalledAgent[],
  context: PlanContext,
  decide: DecideInstall,
): RegistryAgentList {
  if (!snapshot) return { state: 'unavailable', fetchedAt: null, agents: [] };
  const saved = new Map(agents.map((agent) => [agent.plan.registryId, agent]));
  const entries = new Map<string, AcpRegistryEntry>();
  for (const entry of snapshot.entries) {
    if (!isBuiltInAgent(entry.id) && !entries.has(entry.id)) entries.set(entry.id, entry);
  }
  return {
    state: snapshot.stale ? 'stale' : 'ok',
    fetchedAt: snapshot.fetchedAt.toISOString(),
    agents: [...entries.values()]
      .map((entry) => listed(entry, decide(entry, context), saved.get(entry.id)))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function installedAgentState(
  { agent, plan }: Pick<RegistryInstalledAgent, 'agent' | 'plan'>,
  programs: ReadonlySet<PackageProgram>,
): Promise<InstalledAgent['state']> {
  if (plan.method !== 'download') return programs.has(plan.method) ? 'ready' : 'missing_program';
  return (await isProgram(agent.command)) ? 'ready' : 'missing_file';
}

export function installedAgents(
  agents: readonly RegistryInstalledAgent[],
  programs: ReadonlySet<PackageProgram>,
): Promise<InstalledAgent[]> {
  return Promise.all(
    agents.map(async (saved) => ({
      agentId: saved.agent.id,
      registryId: saved.plan.registryId,
      name: saved.agent.name,
      maker: shownMaker(saved.plan.maker),
      method: saved.plan.method,
      version: saved.plan.version,
      state: await installedAgentState(saved, programs),
      updateAvailable: saved.agent.updateAvailable,
      updateNote: saved.updateNote,
      checkedAt: saved.checkedAt,
      signingTeam: saved.signingTeam,
      link: saved.plan.link,
    })),
  );
}

export interface PreviewDetails {
  folder: string | null;
  home: string;
  sizeBytes: number | null;
  signingTeam: string | null;
}

export function installPreview(
  entry: AcpRegistryEntry,
  decision: InstallDecision,
  { folder, home, sizeBytes, signingTeam }: PreviewDetails,
): AgentInstallPreview {
  const plan = decision.ok ? decision.plan : null;
  const download = plan?.method === 'download' ? plan : null;
  return {
    registryId: entry.id,
    name: entry.name,
    maker: shownMaker(entry.authors?.[0]),
    version: entry.version,
    method: plan?.method ?? null,
    refusal: decision.ok ? null : decision.refusal,
    address: download?.address ?? null,
    host: download ? new URL(download.address).host : null,
    sizeBytes,
    sha256: download?.sha256 ?? null,
    package: plan && plan.method !== 'download' ? plan.package : null,
    savedIn: folder && displayPath(folder, home),
    runs: plan ? displayRuns(plan) : [],
    env: plan?.env ?? {},
    license: entry.license ?? null,
    licenseLink: httpsLink(entry.license_url),
    link: vendorLink(entry),
    signingTeam,
    confirm: plan && confirmDigest(plan, entry),
  };
}
