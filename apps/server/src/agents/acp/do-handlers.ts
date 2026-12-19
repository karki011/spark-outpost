import { homedir } from 'node:os';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import type { PathPolicy } from '../../projects/path-policy.ts';
import { isQuiet, type PermissionGate } from '../../providers/provider.ts';
import { writeTextFile } from './fs-handlers.ts';
import { approvalRequestFrom, permissionResponse } from './permission-request.ts';
import { toolNameOf } from './tool-titles.ts';
import type { SubagentAsker } from './subagent-updates.ts';

export interface DoWorkspace {
  policy: PathPolicy;
  cwd: string;
  readable?: readonly string[];
  gate: PermissionGate;
  signal: AbortSignal;
  report: (name: string) => void;
  annotate: (name: string, subagent?: string) => void;
  asker?: (sessionId: string) => SubagentAsker | null;
  mode: () => string | null;
  shownPlan?: () => string | null;
}

const READING_TURN_GATED_TOOLS = new Set(['WebFetch', 'WebSearch', 'Monitor']);

const READ_KINDS: ReadonlySet<string> = new Set(['read', 'search']);

export function readingTurnReviews(
  params: acp.RequestPermissionRequest,
  gate?: PermissionGate,
): boolean {
  if (params.toolCall.kind === 'execute') return true;
  if (gate?.readable?.length && READ_KINDS.has(params.toolCall.kind ?? '')) return true;
  return READING_TURN_GATED_TOOLS.has(toolNameOf(params.toolCall) ?? '');
}

const NEVER_WITHDRAWN = new AbortController().signal;

export function withdrawnNote(title: string | null | undefined): string {
  return `Withdrawn: ${title?.trim() || 'a request'} (the agent stopped asking)`;
}

export async function reviewPermission(
  params: acp.RequestPermissionRequest,
  requestId: string | number | null | undefined,
  workspace: DoWorkspace,
  attachedFiles: readonly string[] = [],
  agentCancel: AbortSignal = NEVER_WITHDRAWN,
): Promise<acp.RequestPermissionResponse> {
  const asker = workspace.asker?.(params.sessionId) ?? null;
  const request = approvalRequestFrom(params, {
    rpcId: requestId === undefined || requestId === null ? null : String(requestId),
    roots: workspace.policy.roots,
    cwd: workspace.cwd,
    home: homedir(),
    mode: workspace.mode(),
    shownPlan: workspace.shownPlan?.() ?? null,
    subagent: asker?.name ?? null,
    attachedFiles,
    readable: workspace.readable ?? [],
  });
  const stopped = AbortSignal.any([workspace.signal, agentCancel]);
  const answer = await workspace.gate.review(request, stopped);
  const withdrawn = agentCancel.aborted && !workspace.signal.aborted;
  if (withdrawn && answer.outcome === 'cancelled') {
    workspace.annotate(withdrawnNote(params.toolCall.title), asker?.id);
    return permissionResponse(answer);
  }
  if (!isQuiet(answer)) workspace.annotate(answer.note, asker?.id);
  return permissionResponse(answer);
}

export function writeWithApproval(
  params: acp.WriteTextFileRequest,
  workspace: DoWorkspace,
): Promise<acp.WriteTextFileResponse> {
  return writeTextFile(params, {
    policy: workspace.policy,
    home: homedir(),
    review: (request) => workspace.gate.review(request, workspace.signal),
    report: workspace.report,
    annotate: workspace.annotate,
  });
}
