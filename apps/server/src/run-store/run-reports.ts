import type { Approval, ModelSwitch, PlanWindow } from '@spark-outpost/contracts';
import type { ProtocolEntry } from '../audit/protocol-entry.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { LiveTitle } from '../titles/auto-title.ts';
import type { RunMetrics } from '../workflow/run-metadata.ts';

const REPORT_KINDS = [
  'capabilities',
  'agent_info',
  'tokens',
  'request_usage',
  'instructions',
  'account',
  'plan_limits',
] as const;

export type ReportedOutput = Extract<ProviderOutput, { kind: (typeof REPORT_KINDS)[number] }>;
export type UsageOutput = Extract<ProviderOutput, { kind: 'usage' }>;
export type SessionSettingsOutput = Extract<ProviderOutput, { kind: 'session_settings' }>;

export function isReport(output: ProviderOutput): output is ReportedOutput {
  return (REPORT_KINDS as readonly string[]).includes(output.kind);
}

export interface ReportTarget {
  runId: string;
  workspaceId: string;
  provider: string;
}

export interface RunReports {
  recordReport(target: ReportTarget, output: ReportedOutput): Promise<void>;
  recordUsage(runId: string, usage: UsageOutput): Promise<void>;
  recordSessionSettings(runId: string, settings: SessionSettingsOutput): Promise<Approval[]>;
  recordModelSwitch(runId: string, change: ModelSwitch): Promise<void>;
  recordErrorDetails(runId: string, details: string): Promise<void>;
  recordMetrics(
    runId: string,
    metrics: RunMetrics,
    liveEstimateUsd: number,
    standardTier?: boolean,
  ): Promise<void>;
  recordSuggestedTitle(runId: string, title: string): Promise<void>;
  applyReportedTitle(
    lease: Lease,
    title: string,
    secretValues: readonly string[],
  ): Promise<LiveTitle>;
  limitedPlanWindow(workspaceId: string, provider: string): Promise<PlanWindow | null>;
}

export interface RunAudit {
  writeAudit(lease: Lease, entries: readonly ProtocolEntry[]): Promise<void>;
}
