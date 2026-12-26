import { describe, expect, it } from 'vitest';
import { QueryClient, type QueryKey } from '@tanstack/react-query';
import type { AppEvent } from '@spark-outpost/contracts';
import { isLiveQueryKey, isStepEvent, mergeInvalidations, usageChats } from './app-event-keys.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const RUN = '33333333-3333-4333-8333-333333333333';

const cached: Record<string, QueryKey> = {
  list: ['conversations'],
  detailA: ['conversations', A],
  detailB: ['conversations', B],
  commandsA: ['conversations', A, 'agent-commands'],
  search: ['conversation-search', 'retry'],
  digest: ['home', 'digest'],
  spendToday: ['home', 'spend', 'today'],
  spendWeek: ['home', 'spend', 'week'],
  health: ['home', 'provider-health'],
  today: ['home', 'today'],
  task: ['tasks', 'task-1'],
  changesA: ['tasks', 'change-summaries', 'task-1'],
  changeFiles: ['tasks', 'task-1', 'changes', 'files', 'v1', '', '', 0],
  auditA: ['audit', A, 'summary'],
  auditB: ['audit', B, 'summary'],
  outcome: ['outcome', RUN],
  analytics: ['analytics', 'overview', '7d', ''],
  usage: ['usage-summary'],
  setup: ['setup'],
  mapProject: ['map', 'project', A],
  mapArea: ['map', 'area', A, 'aaaaaaaaaaaa', 120],
  mapLinks: ['map', 'links', A, B],
  mapLocate: ['map', 'locate', A, 'src/new.ts'],
  mapUnmatched: ['map', 'unmatched', A, B],
  mapNeighbors: ['map', 'neighbors', A, 'src/a.ts', 1, 'v1'],
  ticketInbox: ['tickets', 'inbox'],
  ticketView: ['tickets', 'view', 'linear', 'ENG-1'],
  ticketConnections: ['tickets', 'connections'],
  previewA: ['preview', 'chat', A],
  previewB: ['preview', 'chat', B],
  previewProject: ['preview', 'project', A],
  terminalRemoteA: ['terminal-remote', A],
  terminalRemoteB: ['terminal-remote', B],
};

async function invalidatedWhile(
  streamed: (runId: string, conversationId: string) => boolean,
  ...events: AppEvent[]
): Promise<string[]> {
  const client = new QueryClient();
  for (const key of Object.values(cached)) client.setQueryData(key, 'cached');
  for (const invalidation of mergeInvalidations(events, streamed)) {
    await client.invalidateQueries(invalidation);
  }
  return Object.entries(cached)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
    .sort();
}

const invalidatedBy = (...events: AppEvent[]) => invalidatedWhile(() => false, ...events);

const event = (kind: AppEvent['kind'], conversationId: string | null = A): AppEvent => ({
  kind,
  conversationId,
  runId: kind === 'run' || kind === 'outcome' ? RUN : null,
});

describe('app event invalidation', () => {
  it('a finished run refreshes the chat, the sidebar, Home spend, health and today, and its outcome', async () => {
    expect(await invalidatedBy(event('run'))).toEqual(
      [
        'analytics',
        'auditA',
        'changeFiles',
        'changesA',
        'detailA',
        'health',
        'list',
        'outcome',
        'previewA',
        'spendToday',
        'spendWeek',
        'task',
        'terminalRemoteA',
        'today',
        'usage',
      ].sort(),
    );
  });

  it('a preview server change refreshes every preview on screen and nothing else', async () => {
    expect(await invalidatedBy(event('preview', null))).toEqual([
      'previewA',
      'previewB',
      'previewProject',
    ]);
  });

  it('map progress refreshes the build status and the combined-map queries, not the versioned area pages', async () => {
    expect(await invalidatedBy(event('map', null))).toEqual([
      'mapLinks',
      'mapLocate',
      'mapProject',
      'mapUnmatched',
    ]);
  });

  it('a digest status change refreshes the digest and its spend', async () => {
    expect(await invalidatedBy(event('digest', null))).toEqual([
      'digest',
      'spendToday',
      'spendWeek',
    ]);
  });

  it('a step refreshes the sidebar row, the open chat, its audit summary, live change counts and a phone following its Terminal session', async () => {
    expect(await invalidatedBy(event('step'))).toEqual([
      'auditA',
      'changesA',
      'detailA',
      'list',
      'terminalRemoteA',
    ]);
  });

  it('a step whose name came with it leaves the sidebar and attention to the patch', async () => {
    const started: AppEvent = { ...event('step'), runId: RUN, phase: 'started', step: 'Reading' };
    const finished: AppEvent = { ...event('step'), runId: RUN, phase: 'finished' };
    expect(await invalidatedBy(started)).toEqual(['auditA', 'detailA', 'terminalRemoteA']);
    expect(await invalidatedBy(finished)).toEqual([
      'auditA',
      'changesA',
      'detailA',
      'terminalRemoteA',
    ]);
  });

  it('a step of a run this window streams refetches no open chat', async () => {
    const started: AppEvent = { ...event('step'), runId: RUN, phase: 'started', step: 'Reading' };
    expect(await invalidatedWhile((runId) => runId === RUN, started)).toEqual([
      'auditA',
      'terminalRemoteA',
    ]);
    expect(await invalidatedWhile(() => false, started)).toContain('detailA');
  });

  it('a window that says a chat needs no steps skips that chat alone, and still refetches it for approvals, runs and sub-agents', async () => {
    const started: AppEvent = { ...event('step'), runId: RUN, phase: 'started', step: 'Reading' };
    const covered = (_runId: string, conversationId: string) => conversationId === A;
    expect(await invalidatedWhile(covered, started)).not.toContain('detailA');
    expect(
      await invalidatedWhile((_runId, conversationId) => conversationId === B, started),
    ).toContain('detailA');
    for (const kind of ['approval', 'run', 'subagent'] as const) {
      expect(await invalidatedWhile(covered, { ...event(kind), runId: RUN })).toContain('detailA');
    }
    expect(await invalidatedWhile(covered, { ...event('step'), runId: RUN })).toContain('detailA');
  });

  it('a new usage reading refetches nothing and names the chat whose runs to patch', async () => {
    const reading: AppEvent = { ...event('usage'), runId: RUN };
    expect(await invalidatedWhile((runId) => runId === RUN, reading)).toEqual([]);
    expect(usageChats([reading, reading, event('usage', B)], [])).toEqual([A, B]);
  });

  it('skips the runs patch for a chat whose detail the same batch refetches', () => {
    const events = [event('usage'), event('run'), event('usage', B), event('usage', null)];
    expect(usageChats(events, mergeInvalidations(events))).toEqual([B]);
    expect(usageChats([event('run'), event('step')], [])).toEqual([]);
  });

  it('a sub-agent starting or ending refreshes the sidebar row and the open chat, outside the step lane', async () => {
    expect(await invalidatedBy(event('subagent'))).toEqual(['auditA', 'detailA', 'list']);
    expect(isStepEvent(event('subagent'))).toBe(false);
  });

  it('an approval also refreshes tasks and the day so far', async () => {
    expect(await invalidatedBy(event('approval'))).toEqual([
      'auditA',
      'changeFiles',
      'changesA',
      'detailA',
      'list',
      'task',
      'today',
    ]);
  });

  it('orchestration progress refreshes only that chat', async () => {
    expect(await invalidatedBy(event('orchestration', B))).toEqual(['detailB']);
  });

  it('a conversation change refreshes the list, search results, that chat and its Terminal view on a phone', async () => {
    expect(await invalidatedBy(event('conversation'))).toEqual([
      'detailA',
      'list',
      'previewA',
      'search',
      'terminalRemoteA',
    ]);
  });

  it('a mark on an inbox item refreshes the inbox and the chat list on every surface', async () => {
    const client = new QueryClient();
    client.setQueryData(['attention'], 'cached');
    for (const invalidation of mergeInvalidations([event('attention')])) {
      await client.invalidateQueries(invalidation);
    }
    expect(client.getQueryState(['attention'])?.isInvalidated).toBe(true);
    expect(await invalidatedBy(event('attention'))).toEqual(['list']);
  });

  it('anything that refreshes the chat list refreshes the inbox and Health too', () => {
    for (const kind of ['seen', 'approval', 'run', 'conversation'] as const) {
      const keys = mergeInvalidations([event(kind)]).map((each) => each.queryKey.join('/'));
      expect([kind, keys.includes('attention')]).toEqual([kind, true]);
      expect([kind, keys.includes('conversations/health')]).toEqual([kind, true]);
    }
    const stepKeys = mergeInvalidations([event('calendar')]).map((each) => each.queryKey[0]);
    expect(stepKeys).not.toContain('attention');
  });

  it('progress inside a turn refreshes the chat list but leaves the inbox alone', () => {
    for (const kind of ['subagent', 'task', 'threads_changed', 'teammate', 'step'] as const) {
      const keys = mergeInvalidations([event(kind)]).map((each) => each.queryKey.join('/'));
      expect([kind, keys.includes('conversations')]).toEqual([kind, true]);
      expect([kind, keys.includes('attention')]).toEqual([kind, false]);
      expect([kind, keys.includes('conversations/health')]).toEqual([kind, true]);
    }
  });

  it('a pull request change refreshes the inbox with the chat list', () => {
    const keys = mergeInvalidations([event('pull_request')]).map((each) => each.queryKey.join('/'));
    expect(keys).toContain('attention');
  });

  it('a thread change, a turn and a card refresh the threads of every open Threads tab', () => {
    for (const kind of ['threads_changed', 'run', 'approval', 'conversation'] as const) {
      const keys = mergeInvalidations([event(kind)]).map((each) => each.queryKey.join('/'));
      expect([kind, keys.includes('threads')]).toEqual([kind, true]);
    }
    const quiet = mergeInvalidations([event('usage')]).map((each) => each.queryKey[0]);
    expect(quiet).not.toContain('threads');
  });

  it('a chat marked seen refreshes the chat list and search results', async () => {
    expect(await invalidatedBy(event('seen'))).toEqual(['list', 'search']);
  });

  it('a read chat and a mark on an inbox item refresh Spark states and a Spark’s activity', async () => {
    for (const kind of ['seen', 'attention'] as const) {
      const client = new QueryClient();
      client.setQueryData(['teammates'], 'cached');
      client.setQueryData(['teammates', 'usage', A], 'cached');
      for (const invalidation of mergeInvalidations([event(kind)])) {
        await client.invalidateQueries(invalidation);
      }
      expect([kind, client.getQueryState(['teammates'])?.isInvalidated]).toEqual([kind, true]);
      expect([kind, client.getQueryState(['teammates', 'usage', A])?.isInvalidated]).toEqual([
        kind,
        true,
      ]);
    }
  });

  it('task changes without a chat leave every chat detail alone', async () => {
    expect(await invalidatedBy(event('task', null))).toEqual([
      'changeFiles',
      'changesA',
      'list',
      'task',
      'today',
    ]);
  });

  it('a recorded outcome refreshes that run outcome and analytics', async () => {
    expect(await invalidatedBy(event('outcome'))).toEqual(['analytics', 'outcome']);
  });

  it('a ticket attention change refreshes the inbox and connections but not a single ticket view', async () => {
    expect(await invalidatedBy(event('ticket', null))).toEqual([
      'ticketConnections',
      'ticketInbox',
    ]);
  });

  it('merges a burst of events into one invalidation per key', () => {
    const once = mergeInvalidations([event('run')]);
    expect(mergeInvalidations([event('run'), event('run'), event('step')])).toHaveLength(
      once.length,
    );
  });

  it('marks only pushed query roots as live', () => {
    expect(isLiveQueryKey(['conversations', A])).toBe(true);
    expect(isLiveQueryKey(['home', 'digest'])).toBe(true);
    expect(isLiveQueryKey(['tickets', 'inbox'])).toBe(true);
    expect(isLiveQueryKey(['setup'])).toBe(false);
    expect(isLiveQueryKey(['projects'])).toBe(false);
  });

  it('refetches only that chat’s terminal start phase when it changes', () => {
    const invalidations = mergeInvalidations([
      { kind: 'terminal_start', conversationId: A, runId: null },
    ]);
    expect(invalidations).toEqual([
      { queryKey: ['terminal-start', A], exact: true },
      { queryKey: ['native-terminal', A], exact: true },
    ]);
    expect(
      mergeInvalidations([{ kind: 'terminal_start', conversationId: null, runId: null }]),
    ).toEqual([]);
  });

  it('refetches every calendar query, and the agent connectors, when the calendar changes', () => {
    expect(mergeInvalidations([{ kind: 'calendar', conversationId: null, runId: null }])).toEqual([
      { queryKey: ['calendar'] },
      { queryKey: ['agent-connectors'], exact: true },
    ]);
    expect(isLiveQueryKey(['calendar', 'day', '2026-10-16'])).toBe(true);
  });

  it('refetches the pause state when Spark is paused or resumed elsewhere', () => {
    expect(
      mergeInvalidations([{ kind: 'spark_pause', conversationId: null, runId: null }]),
    ).toEqual([{ queryKey: ['spark-pause'], exact: true }]);
  });
});

it('waits for reconciliation before updating only the GitHub inbox and review queries', () => {
  expect(mergeInvalidations([event('github_hint', null)])).toEqual([]);
  expect(mergeInvalidations([event('github_inbox', null)])).toEqual([
    { queryKey: ['github', 'inbox'] },
    { queryKey: ['github', 'reviews-linked'] },
    { queryKey: ['github', 'reviews'] },
  ]);
  expect(isLiveQueryKey(['github', 'inbox'])).toBe(true);
  expect(isLiveQueryKey(['github', 'details'])).toBe(false);
});
