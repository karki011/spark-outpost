import {
  approvalSchema,
  projectSchema,
  railFlagSchema,
  revertRunResponseSchema,
  runChangesSchema,
  runRevertCheckSchema,
  type Approval,
  type ApprovalDecisionRequest,
  type Project,
  type RailFlag,
  type RailFlagDecision,
  type RevertRunResponse,
  type RunChanges,
  type RunRevertCheck,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const approvalKeys = {
  changes: (runId: string) => ['run-changes', runId] as const,
  revertCheck: (runId: string) => ['run-revert-check', runId] as const,
};

export function createApprovalsApi({ request }: PlaceConnection) {
  return {
    decide: (id: string, decision: ApprovalDecisionRequest): Promise<Approval> =>
      request(approvalSchema, `/approvals/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify(decision),
      }),
    restore: (id: string): Promise<Approval> =>
      request(approvalSchema, `/approvals/${id}/restore`, { method: 'POST', body: '{}' }),
    retry: (id: string): Promise<Approval> =>
      request(approvalSchema, `/approvals/${id}/retry`, { method: 'POST', body: '{}' }),
    hold: (id: string): Promise<Approval> =>
      request(approvalSchema, `/approvals/${id}/hold`, { method: 'POST', body: '{}' }),
    changes: (runId: string): Promise<RunChanges> =>
      request(runChangesSchema, `/runs/${runId}/changes`),
    revertCheck: (runId: string): Promise<RunRevertCheck> =>
      request(runRevertCheckSchema, `/runs/${runId}/revert-check`),
    revert: (runId: string): Promise<RevertRunResponse> =>
      request(revertRunResponseSchema, `/runs/${runId}/revert`, { method: 'POST', body: '{}' }),
    decideFlag: (id: string, decision: RailFlagDecision): Promise<RailFlag> =>
      request(railFlagSchema, `/rail-flags/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify(decision),
      }),
    setAllowlist: (projectId: string, commandAllowlist: string[]): Promise<Project> =>
      request(projectSchema, `/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({ commandAllowlist }),
      }),
  };
}

export const approvalsApi = apiFor(LOCAL_CONNECTION, createApprovalsApi);
