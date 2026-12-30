import { z } from 'zod';
import {
  nativeTerminalSessionSchema,
  nativeTerminalLaunchResponseSchema,
  createShellResponseSchema,
  createTerminalResponseSchema,
  shellBusyResponseSchema,
  terminalAgentSchema,
  terminalStartSchema,
  terminalRemoteViewSchema,
  terminalImageResponseSchema,
  type TerminalApprovalDecision,
  type CreateShellResponse,
  type CreateTerminalResponse,
  type NativeTerminalProvider,
  type ProviderId,
  type TerminalStep,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';
import { colorsFromTokens } from './terminal-theme.ts';

export interface TerminalTicket {
  id: string;
  token: string;
}

export function createTerminalSessionApi({ request, send }: PlaceConnection) {
  return {
    create: (provider: ProviderId, step: TerminalStep): Promise<CreateTerminalResponse> =>
      request(createTerminalResponseSchema, '/terminal/sessions', {
        method: 'POST',
        body: JSON.stringify({ provider, step }),
      }),
    createShell: (conversationId: string | null): Promise<CreateShellResponse> =>
      request(createShellResponseSchema, '/terminal/shells', {
        method: 'POST',
        body: JSON.stringify({ conversationId }),
      }),
    runningCommand: async (sessionId: string): Promise<string | null> => {
      const busy = await request(shellBusyResponseSchema, `/terminal/sessions/${sessionId}/busy`);
      return busy.command;
    },
    remove: async (id: string): Promise<void> => {
      const response = await send(`/terminal/sessions/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('The terminal could not be stopped. Try again.');
    },
  };
}

const localSessions = apiFor(LOCAL_CONNECTION, createTerminalSessionApi);

export function createTerminalSession(
  provider: ProviderId,
  step: TerminalStep,
): Promise<CreateTerminalResponse> {
  return localSessions.create(provider, step);
}

export function createShell(conversationId: string | null): Promise<CreateShellResponse> {
  return localSessions.createShell(conversationId);
}

export function runningCommand(sessionId: string): Promise<string | null> {
  return localSessions.runningCommand(sessionId);
}

export function streamUrl(session: TerminalTicket, cols: number, rows: number): string {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const query = new URLSearchParams({
    token: session.token,
    cols: String(cols),
    rows: String(rows),
  });
  return `${protocol}://${window.location.host}/api/terminal/sessions/${session.id}/stream?${query}`;
}

export function deleteTerminalSession(id: string): Promise<void> {
  return localSessions.remove(id);
}

export const nativeTerminalKey = (conversationId: string) =>
  ['native-terminal', conversationId] as const;

export const terminalStartKey = (conversationId: string) =>
  ['terminal-start', conversationId] as const;

export const terminalRemoteKey = (conversationId: string) =>
  ['terminal-remote', conversationId] as const;

export function createTerminalRemoteApi({ request }: PlaceConnection) {
  return {
    view: (conversationId: string) =>
      request(terminalRemoteViewSchema, `/conversations/${conversationId}/terminal/transcript`),
    message: (conversationId: string, text: string, now = false) =>
      request(z.null(), `/conversations/${conversationId}/terminal/message`, {
        method: 'POST',
        body: JSON.stringify(now ? { text, now } : { text }),
      }),
    interrupt: (conversationId: string) =>
      request(z.null(), `/conversations/${conversationId}/terminal/interrupt`, { method: 'POST' }),
    decide: (conversationId: string, decision: TerminalApprovalDecision) =>
      request(z.null(), `/conversations/${conversationId}/terminal/approval`, {
        method: 'POST',
        body: JSON.stringify(decision),
      }),
  };
}

export const terminalRemoteApi = apiFor(LOCAL_CONNECTION, createTerminalRemoteApi);

export function createNativeTerminalApi({ request }: PlaceConnection) {
  return {
    agents: () => request(z.array(terminalAgentSchema), '/terminal-agents'),
    startPhase: (conversationId: string) =>
      request(terminalStartSchema, `/conversations/${conversationId}/terminal/start`),
    stop: (conversationId: string) =>
      request(z.null(), `/conversations/${conversationId}/terminal`, { method: 'DELETE' }),
    get: (conversationId: string) =>
      request(nativeTerminalSessionSchema.nullable(), `/conversations/${conversationId}/terminal`),
    launch: (
      conversationId: string,
      body: {
        provider?: NativeTerminalProvider;
        prompt?: string;
        messageId?: string;
        resume?: boolean;
      } = {},
    ) =>
      request(nativeTerminalLaunchResponseSchema, `/conversations/${conversationId}/terminal`, {
        method: 'POST',
        body: JSON.stringify({ ...body, colors: colorsFromTokens() ?? undefined }),
      }),
    saveImage: (conversationId: string, attachmentId: string) =>
      request(terminalImageResponseSchema, `/conversations/${conversationId}/terminal/images`, {
        method: 'POST',
        body: JSON.stringify({ attachmentId }),
      }),
    attach: (id: string) =>
      request(createShellResponseSchema, `/terminal/sessions/${id}/attach`, {
        method: 'POST',
        body: '{}',
      }),
  };
}

export const nativeTerminalApi = apiFor(LOCAL_CONNECTION, createNativeTerminalApi);
