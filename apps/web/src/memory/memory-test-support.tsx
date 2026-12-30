import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import type { ReactNode } from 'react';
import type {
  AssistantSettingsView,
  MemoryCommandResult,
  RemoteSession,
  SparkMemoryLine,
  SparkMemoryView,
  TeammateList,
} from '@spark-outpost/contracts';
import { createAssistantApi } from '../api/assistant.ts';
import { createPhoneApi } from '../phone/phone-api.ts';
import { sparkView, uuid } from '../sparks-page/spark-test-support.ts';
import { createTeammatesApi } from '../teammates/teammates-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const assistantApi = apiFor(LOCAL_CONNECTION, createAssistantApi);
const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);
const teammatesApi = apiFor(LOCAL_CONNECTION, createTeammatesApi);

export const juniper = sparkView('Juniper');
export const atlas = sparkView('Atlas');
export const OP = uuid(7001);

export function workspace({ remote = false, assistantName = 'Nova' as string | null } = {}) {
  vi.spyOn(phoneApi, 'session').mockResolvedValue({ remote } as RemoteSession);
  vi.spyOn(teammatesApi, 'list').mockResolvedValue({
    teammates: [juniper, atlas],
    starters: [],
    defaultTeammateId: null,
  } satisfies TeammateList);
  vi.spyOn(assistantApi, 'settings').mockResolvedValue({
    identity: { name: assistantName, face: null },
  } as AssistantSettingsView);
}

export function result(extra: Partial<MemoryCommandResult> = {}): MemoryCommandResult {
  return {
    operationId: OP,
    outcome: 'added',
    reason: null,
    target: { kind: 'spark', sparkId: juniper.id, name: 'Juniper' },
    lineId: uuid(7100),
    undoUntil: '2099-01-01T00:00:00.000Z',
    undone: false,
    ...extra,
  };
}

export function line(n: number, extra: Partial<SparkMemoryLine> = {}): SparkMemoryLine {
  return {
    id: uuid(7200 + n),
    text: `Line ${n}`,
    source: 'user',
    conversationId: null,
    conversationTitle: null,
    revision: 1,
    held: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...extra,
  };
}

export function memoryView(lines: SparkMemoryLine[], sparkId = juniper.id): SparkMemoryView {
  return {
    sparkId,
    lines,
    usedChars: lines.reduce((sum, entry) => sum + entry.text.length, 0),
    maxChars: 1500,
    maxLines: 20,
    lineMaxLength: 200,
    suggestions: 0,
    learning: false,
    learned: [],
  };
}

export interface Call {
  method: string;
  url: string;
  body: unknown;
}

type Answer = { status?: number; body: unknown } | 'offline';

export function serve(answer: (call: Call, index: number) => Answer) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const call = {
        method: init.method ?? 'GET',
        url: typeof input === 'string' ? input : input.toString(),
        body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
      };
      calls.push(call);
      const reply = answer(call, calls.length - 1);
      if (reply === 'offline') throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

export function withClient(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  return { client, tree: <QueryClientProvider client={client}>{children}</QueryClientProvider> };
}
