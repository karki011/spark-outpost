import { ProviderError, UsageLimitError, type ProviderOutput } from '../providers/provider.ts';
import type { RunReports } from '../run-store/run-reports.ts';
import { withWindowReset } from '../usage/plan-limits.ts';
import { APPROVAL_TIMEOUT_MESSAGE } from './approval-gate.ts';
import { errorDetails } from './model-guard.ts';
import type { StopReason } from './run-control.ts';
import type { UsageLimitStop } from './usage-wait.ts';

const GENERIC_PROVIDER_FAILURE =
  'The provider stopped with an unexpected error. Nothing after the last completed step was changed.';

export function failureMessage(error: unknown, reason: StopReason | null): string {
  if (reason === 'approval_timeout') return APPROVAL_TIMEOUT_MESSAGE;
  if (error instanceof ProviderError) return error.message;
  console.error('Run failed unexpectedly', error);
  return GENERIC_PROVIDER_FAILURE;
}

const KEPT_AFTER_CANCEL: ReadonlySet<ProviderOutput['kind']> = new Set([
  'step_started',
  'step_finished',
  'tool_started',
  'tool_input',
  'tool_result',
  'command_started',
  'command_described',
  'command_output',
  'command_finished',
  'subagent_started',
  'subagent_report',
  'subagent_finished',
]);

function droppedAfterCancel(output: ProviderOutput): boolean {
  if (output.kind === 'step_started') return !output.tool;
  return output.kind === 'step_finished' && output.failed === true;
}

export function keptAfterCancel(output: ProviderOutput): boolean {
  return KEPT_AFTER_CANCEL.has(output.kind) && !droppedAfterCancel(output);
}

interface FailedTurn {
  error: string;
  quota?: boolean;
  usageLimit?: UsageLimitStop;
}

export async function failedTurn(
  reports: Pick<RunReports, 'limitedPlanWindow' | 'recordErrorDetails'>,
  target: { runId: string; workspaceId: string; provider: string },
  failure: { error: unknown; reason: StopReason | null; worked: boolean },
): Promise<FailedTurn> {
  const { error } = failure;
  const details = errorDetails(error);
  if (details) await reports.recordErrorDetails(target.runId, details).catch(() => undefined);
  const message = failureMessage(error, failure.reason);
  if (!(error instanceof UsageLimitError)) return { error: message };
  const window = await reports
    .limitedPlanWindow(target.workspaceId, target.provider)
    .catch(() => null);
  return {
    error: withWindowReset(error, window, message),
    ...(error.quota && !failure.reason ? { quota: true } : {}),
    usageLimit: {
      agentName: error.agentName,
      resetsAt: window?.resetsAt ?? null,
      worked: failure.worked,
    },
  };
}
