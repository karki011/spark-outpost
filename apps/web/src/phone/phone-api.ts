import { z } from 'zod';
import {
  pairingStartSchema,
  passkeyCreationOptionsSchema,
  passkeyRequestOptionsSchema,
  remoteCardAnsweringSchema,
  pendingPairingListSchema,
  pushContactStateSchema,
  pushStateSchema,
  pushTestResultSchema,
  remoteAccessSchema,
  remoteAuditListSchema,
  remoteDeviceListSchema,
  remoteDeviceSchema,
  remotePasskeyListSchema,
  remoteSessionSchema,
  remoteSwitchesSchema,
  tailscaleStateSchema,
  type PairingStart,
  type PasskeyAssertion,
  type PasskeyCreationOptions,
  type PasskeyRegistration,
  type PasskeyRequestOptions,
  type RemoteCardAnswering,
  type PendingPairing,
  type PushContactState,
  type PushState,
  type PushSubscribeRequest,
  type PushTestResult,
  type RemoteAccess,
  type RemoteAuditEntry,
  type RemoteDevice,
  type RemotePasskey,
  type RemoteSession,
  type RemoteSwitches,
  type TailscaleState,
  type UpdateRemoteAccessRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const phoneKeys = {
  all: ['phone'] as const,
  session: ['phone', 'session'] as const,
  tailscale: ['phone', 'tailscale'] as const,
  access: ['phone', 'access'] as const,
  devices: ['phone', 'devices'] as const,
  pairings: ['phone', 'pairings'] as const,
  audit: ['phone', 'audit'] as const,
  passkeys: ['phone', 'passkeys'] as const,
  push: ['phone', 'push'] as const,
  pushLocal: ['phone', 'push', 'local'] as const,
  pushContact: ['phone', 'push', 'contact'] as const,
};

const post = { method: 'POST', body: '{}' };

export function remoteSession(connection: PlaceConnection): Promise<RemoteSession> {
  return connection.request(remoteSessionSchema, '/remote/session');
}

export function createPhoneApi(connection: PlaceConnection) {
  const { request } = connection;
  return {
    session: (): Promise<RemoteSession> => remoteSession(connection),
    tailscale: (): Promise<TailscaleState> => request(tailscaleStateSchema, '/remote/tailscale'),
    access: (): Promise<RemoteAccess> => request(remoteAccessSchema, '/remote/access'),
    setAccess: (body: UpdateRemoteAccessRequest): Promise<RemoteAccess> =>
      request(remoteAccessSchema, '/remote/access', { method: 'PUT', body: JSON.stringify(body) }),
    turn: (to: 'on' | 'off'): Promise<TailscaleState> =>
      request(tailscaleStateSchema, `/remote/tailscale/${to}`, post),
    devices: async (): Promise<RemoteDevice[]> =>
      (await request(remoteDeviceListSchema, '/remote/devices')).devices,
    rename: (id: string, name: string): Promise<RemoteDevice> =>
      request(remoteDeviceSchema, `/remote/devices/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }),
    revoke: async (id: string): Promise<RemoteDevice[]> =>
      (await request(remoteDeviceListSchema, `/remote/devices/${id}`, { method: 'DELETE' }))
        .devices,
    testPush: (id: string): Promise<PushTestResult> =>
      request(pushTestResultSchema, `/remote/devices/${id}/push/test`, post),
    disconnectAll: async (): Promise<RemoteDevice[]> =>
      (await request(remoteDeviceListSchema, '/remote/devices/disconnect-all', post)).devices,
    startPairing: (): Promise<PairingStart> =>
      request(pairingStartSchema, '/remote/pairings', post),
    pairings: async (): Promise<PendingPairing[]> =>
      (await request(pendingPairingListSchema, '/remote/pairings')).pairings,
    answerPairing: async (id: string, answer: 'confirm' | 'deny'): Promise<PendingPairing[]> =>
      (await request(pendingPairingListSchema, `/remote/pairings/${id}/${answer}`, post)).pairings,
    setSwitches: (change: Partial<RemoteSwitches>): Promise<RemoteSwitches> =>
      request(remoteSwitchesSchema, '/remote/switches', {
        method: 'PATCH',
        body: JSON.stringify(change),
      }),
    setCardAnswering: (change: Partial<RemoteCardAnswering>): Promise<RemoteCardAnswering> =>
      request(remoteCardAnsweringSchema, '/remote/card-answering', {
        method: 'PATCH',
        body: JSON.stringify(change),
      }),
    stepUpOptions: (approvalId: string): Promise<PasskeyRequestOptions> =>
      request(passkeyRequestOptionsSchema, `/approvals/${approvalId}/step-up/options`, post),
    stepUp: async (approvalId: string, assertion: PasskeyAssertion): Promise<void> => {
      await request(z.unknown(), `/approvals/${approvalId}/step-up`, {
        method: 'POST',
        body: JSON.stringify(assertion),
      });
    },
    audit: async (): Promise<RemoteAuditEntry[]> =>
      (await request(remoteAuditListSchema, '/remote/audit')).entries,
    removePasskeys: async (deviceId: string): Promise<RemoteDevice[]> =>
      (
        await request(remoteDeviceListSchema, `/remote/devices/${deviceId}/passkeys`, {
          method: 'DELETE',
        })
      ).devices,
    passkeys: async (): Promise<RemotePasskey[]> =>
      (await request(remotePasskeyListSchema, '/remote/passkeys')).passkeys,
    passkeyOptions: (): Promise<PasskeyCreationOptions> =>
      request(passkeyCreationOptionsSchema, '/remote/passkeys/options', post),
    savePasskey: async (registration: PasskeyRegistration): Promise<RemotePasskey[]> =>
      (
        await request(remotePasskeyListSchema, '/remote/passkeys', {
          method: 'POST',
          body: JSON.stringify(registration),
        })
      ).passkeys,
    pushContact: (): Promise<PushContactState> =>
      request(pushContactStateSchema, '/remote/push/contact'),
    savePushContact: (contact: string | null): Promise<PushContactState> =>
      request(pushContactStateSchema, '/remote/push/contact', {
        method: 'PUT',
        body: JSON.stringify({ contact }),
      }),
    push: (): Promise<PushState> => request(pushStateSchema, '/remote/push'),
    subscribePush: (subscription: PushSubscribeRequest): Promise<PushState> =>
      request(pushStateSchema, '/remote/push/subscription', {
        method: 'PUT',
        body: JSON.stringify(subscription),
      }),
    unsubscribePush: (endpoint: string): Promise<PushState> =>
      request(pushStateSchema, '/remote/push/subscription', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint }),
      }),
  };
}

export const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);
