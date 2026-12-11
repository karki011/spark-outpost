import type * as acp from '@agentclientprotocol/sdk/unstable';

const ONE_TIME_KINDS: ReadonlySet<string> = new Set(['allow_once', 'reject_once']);

export const CANCELLED: acp.RequestPermissionResponse = { outcome: { outcome: 'cancelled' } };

export function rememberOnlyNote(title: string): string {
  return `Declined: ${title} (the agent only offered to remember the answer, so Spark declined; you can allow it in the agent's own settings)`;
}

export function oneTimeRequest(
  params: acp.RequestPermissionRequest,
): acp.RequestPermissionRequest | null {
  const options = params.options.filter((option) => ONE_TIME_KINDS.has(option.kind));
  return options.length > 0 ? { ...params, options } : null;
}

export function oneTimeResponse(
  offered: acp.RequestPermissionRequest,
  response: acp.RequestPermissionResponse,
): acp.RequestPermissionResponse {
  if (response.outcome.outcome !== 'selected') return response;
  const { optionId } = response.outcome;
  return offered.options.some((option) => option.optionId === optionId) ? response : CANCELLED;
}
