import { recordAccount } from '../model-access/store.ts';
import { insertProtocolEntries } from '../persistence/audit-log.ts';
import { applyReportedTitle, recordSuggestedTitle } from '../persistence/auto-title.ts';
import type { Db } from '../persistence/db.ts';
import { recordRequestUsage } from '../persistence/prompt-cache.ts';
import { limitedPlanWindow, recordPlan } from '../usage/plan-limits.ts';
import { saveErrorDetails, saveModelSwitch } from '../workflow/model-guard.ts';
import {
  recordAgentInfo,
  recordCapabilities,
  recordFollowedInstructions,
  recordRunMetrics,
  recordSessionSettings,
  recordTokens,
  recordUsage,
} from '../workflow/run-metadata.ts';
import type { ReportTarget, ReportedOutput, RunAudit, RunReports } from './run-reports.ts';

async function recordReport(db: Db, target: ReportTarget, output: ReportedOutput): Promise<void> {
  switch (output.kind) {
    case 'capabilities':
      return recordCapabilities(db, target, output.report);
    case 'agent_info':
      return recordAgentInfo(db, target.runId, output);
    case 'tokens':
      return recordTokens(db, target.runId, output);
    case 'request_usage':
      return recordRequestUsage(db, target.runId, output.request, new Date());
    case 'instructions':
      return recordFollowedInstructions(db, target.runId, output.files);
    case 'account':
      return recordAccount(db, target.workspaceId, target.provider, output.account);
    case 'plan_limits':
      return recordPlan(db, target, output);
  }
}

export function pgRunReports(db: Db): RunReports & RunAudit {
  return {
    recordReport: (target, output) => recordReport(db, target, output),
    recordUsage: (runId, usage) => recordUsage(db, runId, usage),
    recordSessionSettings: (runId, settings) => recordSessionSettings(db, runId, settings),
    recordModelSwitch: (runId, change) => saveModelSwitch(db, runId, change),
    recordErrorDetails: (runId, details) => saveErrorDetails(db, runId, details),
    recordMetrics: (runId, metrics, estimate, standardTier) =>
      recordRunMetrics(db, runId, metrics, estimate, standardTier),
    recordSuggestedTitle: (runId, title) => recordSuggestedTitle(db, runId, title),
    applyReportedTitle: (lease, title, secretValues) =>
      applyReportedTitle(db, lease, title, secretValues),
    limitedPlanWindow: (workspaceId, provider) =>
      limitedPlanWindow(db, workspaceId, provider, new Date()),
    writeAudit: (lease, entries) => insertProtocolEntries(db, lease, entries),
  };
}
