import { vi } from 'vitest';
import type {
  SparkActivity,
  SparkUsage,
  TeammateView,
  TeammateWork,
  WorkflowRun,
  WorkflowSchedule,
} from '@spark-outpost/contracts';

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export function sparkView(name: string, extra: Partial<TeammateView> = {}): TeammateView {
  return {
    id: uuid(name.charCodeAt(0) * 100 + name.length),
    name,
    role: 'Code reviewer',
    face: { shape: 'round', color: 'sky' },
    faceAuto: true,
    provider: null,
    model: null,
    effort: null,
    agentMode: null,
    level: null,
    section: null,
    instructions: '',
    instructionsPath: null,
    projectIds: [],
    homeConversationId: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    state: 'idle',
    chatCount: 0,
    lastActivity: null,
    running: 0,
    needsYou: 0,
    needsYouKeys: [],
    workingIn: [],
    foundSomething: 0,
    ...extra,
  };
}

export function work(n: number, extra: Partial<TeammateWork> = {}): TeammateWork {
  return {
    runId: uuid(1000 + n),
    conversationId: uuid(2000 + n),
    conversationTitle: `Chat ${n}`,
    projectName: 'spark-outpost',
    workflowName: null,
    kind: 'chat',
    ...extra,
  };
}

export function activity(n: number, extra: Partial<SparkActivity> = {}): SparkActivity {
  return {
    id: uuid(3000 + n),
    kind: 'job',
    conversationId: uuid(2000 + n),
    title: `Job ${n}`,
    workflowName: null,
    status: 'succeeded',
    at: '2026-12-13T09:00:00Z',
    tokens: 0,
    costUsd: null,
    requestedBy: 'user',
    provider: 'claude',
    model: 'claude-sonnet-4-5',
    ...extra,
  };
}

const NO_TOTALS = { count: 0, lastAt: null, tokens: 0, costUsd: null };

export function usage(extra: Partial<SparkUsage> = {}): SparkUsage {
  return {
    workflows: [],
    sparks: [],
    chats: NO_TOTALS,
    jobs: NO_TOTALS,
    steps: NO_TOTALS,
    recent: [],
    ...extra,
  };
}

export function schedule(extra: Partial<WorkflowSchedule> = {}): WorkflowSchedule {
  return {
    enabled: true,
    every: 2,
    unit: 'hours',
    days: [],
    from: '00:00',
    to: null,
    anchor: '2026-12-01',
    projectId: null,
    message: '',
    missed: 'skip',
    ...extra,
  };
}

export function workflowRun(n: number, extra: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: uuid(4000 + n),
    workflowId: 'pip-check',
    workflowName: 'Pip check',
    kind: 'run',
    source: 'schedule',
    status: 'succeeded',
    conversationId: uuid(2000 + n),
    pull: null,
    runId: null,
    reportMessageId: null,
    stoppedBy: null,
    steps: [],
    spend: { tokens: 0, costUsd: null, costSource: null },
    startedAt: '2026-12-13T10:00:00.000Z',
    finishedAt: '2026-12-13T10:01:00.000Z',
    ...extra,
  };
}

type Reply = unknown | ((init: RequestInit | undefined) => unknown);

export interface FakeServer {
  calls: string[];
  routes: Map<string, Reply>;
  count(path: string | RegExp): number;
}

export function fakeServer(routes: Record<string, Reply>): FakeServer {
  const server: FakeServer = {
    calls: [],
    routes: new Map(Object.entries(routes)),
    count: (path) =>
      server.calls.filter((call) =>
        typeof path === 'string' ? call.endsWith(` ${path}`) : path.test(call),
      ).length,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      server.calls.push(`${method} ${url}`);
      const reply = server.routes.get(`${method} ${url}`);
      if (reply === undefined) {
        return new Response(JSON.stringify({ error: 'Not in this test' }), { status: 404 });
      }
      const body = await (typeof reply === 'function'
        ? (reply as (init?: RequestInit) => unknown)(init)
        : reply);
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return server;
}
