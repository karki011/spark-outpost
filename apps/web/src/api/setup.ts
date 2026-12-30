import {
  fullDiskAccessSchema,
  gitStatusSchema,
  setupStateSchema,
  verifyEventSchema,
  type ConnectableId,
  type FullDiskAccessStatus,
  type GitStatus,
  type ProviderId,
  type SetupState,
  type UpdateProfileRequest,
  type UpdateProviderDefaultsRequest,
  type VerifyEvent,
  type VerifyRequest,
} from '@spark-outpost/contracts';
import { ApiError, LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const setupKey = ['setup'] as const;

export function jevConnected(setup: SetupState | undefined): boolean {
  return setup?.advisors.some((advisor) => advisor.id === 'jev' && !!advisor.connection) ?? false;
}

export function createSetupApi({ request }: PlaceConnection) {
  return {
    get: (): Promise<SetupState> => request(setupStateSchema, '/setup'),
    git: (): Promise<GitStatus> => request(gitStatusSchema, '/setup/git'),
    fullDiskAccess: (): Promise<FullDiskAccessStatus> =>
      request(fullDiskAccessSchema, '/setup/full-disk-access'),
    installGit: (): Promise<GitStatus> =>
      request(gitStatusSchema, '/setup/git/install', { method: 'POST', body: '{}' }),
    updateProfile: (update: UpdateProfileRequest): Promise<SetupState> =>
      request(setupStateSchema, '/profile', { method: 'PATCH', body: JSON.stringify(update) }),
    updateDefaults: (
      provider: ProviderId,
      update: UpdateProviderDefaultsRequest,
    ): Promise<SetupState> =>
      request(setupStateSchema, `/providers/${provider}/defaults`, {
        method: 'PATCH',
        body: JSON.stringify(update),
      }),
    sendTestMessage: (provider: ProviderId): Promise<SetupState> =>
      request(setupStateSchema, `/providers/${provider}/test`, { method: 'POST', body: '{}' }),
    disconnect: (provider: ConnectableId): Promise<SetupState> =>
      request(setupStateSchema, `/providers/${provider}/connection`, {
        method: 'DELETE',
        body: '{}',
      }),
  };
}

export const setupApi = apiFor(LOCAL_CONNECTION, createSetupApi);

export async function verifyProvider(
  provider: ConnectableId,
  body: VerifyRequest,
  onEvent: (event: VerifyEvent) => void,
): Promise<void> {
  const response = await fetch(`/api/providers/${provider}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const reason = typeof payload?.error === 'string' ? payload.error : null;
    throw new ApiError(
      response.status,
      reason ?? `Verification could not start (${response.status}).`,
    );
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = verifyEventSchema.safeParse(JSON.parse(line));
      if (event.success) onEvent(event.data);
    }
  }
}
