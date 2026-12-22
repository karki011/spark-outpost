import type { AcpRegistryEntry, AgentInstallReason, AgentRefusal } from '@spark-outpost/contracts';
import type { VersionPin } from '../../persistence/registry-agents.ts';
import type { DownloadPlan, InstallPlan } from './plan-schema.ts';

export type MacPlatform = DownloadPlan['platform'];
export type PackageProgram = 'npx' | 'uvx';

export interface PlanContext {
  platform: MacPlatform | null;
  programs: ReadonlySet<PackageProgram>;
  pins: readonly VersionPin[];
}

export type InstallDecision =
  { ok: true; plan: InstallPlan } | { ok: false; refusal: AgentRefusal };

export type DecideInstall = (entry: AcpRegistryEntry, context: PlanContext) => InstallDecision;

export class AgentInstallError extends Error {
  readonly reason: AgentInstallReason;

  constructor(reason: AgentInstallReason, message: string) {
    super(message);
    this.name = 'AgentInstallError';
    this.reason = reason;
  }
}

export interface InstallJob {
  installId: string;
  plan: DownloadPlan;
  signal: AbortSignal;
}

export interface PlacedAgent {
  folder: string;
  command: string;
  signingTeam: string | null;
}

export interface SweepInput {
  references: () => Promise<{ folders: ReadonlySet<string>; installIds: ReadonlySet<string> }>;
  inUse: (registryId: string, folder: string) => Promise<boolean>;
}

export interface InstallEngine {
  folderFor(plan: DownloadPlan): string;
  downloadSize(address: string, signal: AbortSignal): Promise<number | null>;
  download(
    job: InstallJob,
    onProgress: (receivedBytes: number, totalBytes: number | null) => void,
  ): Promise<void>;
  verify(job: InstallJob): Promise<void>;
  place(job: InstallJob): Promise<PlacedAgent>;
  discard(installId: string): Promise<void>;
  sweep(input: SweepInput): Promise<void>;
}
