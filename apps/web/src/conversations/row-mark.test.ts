import { describe, expect, it } from 'vitest';
import type { ConversationSummary, ThreadStatus } from '@spark-outpost/contracts';
import {
  busyChats,
  keepInSummary,
  markOf,
  newNote,
  rollUp,
  rowStatusText,
  tuckDone,
} from './row-mark.ts';

const NOW = Date.parse('2026-11-18T10:00:00.000Z');

function chat(id: string, overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id,
    title: id,
    updatedAt: '2026-11-18T09:00:00.000Z',
    projectIds: [],
    latestRun: null,
    archivedAt: null,
    pinnedAt: null,
    pinnedOrder: null,
    projectOrder: null,
    unread: false,
    needsInput: false,
    attention: null,
    titleSource: 'message',
    category: null,
    ...overrides,
  };
}

const run = (status: string, extra: Record<string, unknown> = {}) =>
  ({
    id: '00000000-0000-4000-8000-000000000002',
    status,
    error: null,
    step: null,
    needsYou: null,
    ...extra,
  }) as ConversationSummary['latestRun'];

const attention = (kind: string, extra: Record<string, unknown> = {}) =>
  ({ kind, title: 'Run the suite', ...extra }) as ConversationSummary['attention'];

const terminal = (state: string) =>
  chat(`terminal ${state}`, {
    sessionType: 'terminal',
    terminal: { state, updatedAt: '2026-11-18T09:57:00.000Z' },
  } as Partial<ConversationSummary>);

const sub = (id: string, status: ThreadStatus, extra: Partial<ConversationSummary> = {}) =>
  chat(id, { parent: { id: 'lead', title: 'Lead' }, thread: { position: 0, status }, ...extra });

const working = chat('working', { latestRun: run('running', { step: 'Reading files' }) });
const waiting = chat('waiting', {
  needsInput: true,
  attention: attention('permission'),
  waitingSince: '2026-11-18T09:57:00.000Z',
  latestRun: run('awaiting_approval'),
});
const failed = chat('failed', { latestRun: run('failed', { error: 'Rate limit reached.' }) });
const finished = chat('finished', {
  unread: true,
  latestRun: run('succeeded', { finishedAt: '2026-11-18T09:41:00.000Z' }),
});
const flagged = chat('flagged', {
  attention: attention('flag', { title: 'Sent data after reading' }),
  latestRun: run('succeeded'),
});

describe('keepInSummary', () => {
  it('keeps open, working and waiting chats above the sidebar limits', () => {
    const chats = [
      working,
      waiting,
      sub('approval', 'needs_you'),
      sub('job', 'working'),
      finished,
      failed,
    ];
    expect(
      chats.filter((item) => keepInSummary(item, [finished.id])).map((item) => item.id),
    ).toEqual(['working', 'waiting', 'approval', 'job', 'finished']);
  });
});

describe('markOf', () => {
  it('marks every waiting kind as needs you', () => {
    const kinds = [
      waiting,
      chat('input', { needsInput: true, latestRun: run('running') }),
      chat('stuck', { needsInput: true, attention: attention('stuck') }),
      chat('plan', { needsInput: true, planPhase: 'ready', latestRun: run('awaiting_approval') }),
      chat('feedback', {
        needsInput: true,
        attention: attention('permission', { prFeedback: {} }),
      }),
      terminal('waiting_for_permission'),
      terminal('waiting_for_input'),
      chat('asks', { unread: true, latestRun: run('succeeded', { needsYou: 'Pick a branch' }) }),
    ];
    expect(kinds.map((kind) => markOf(kind, false))).toEqual(kinds.map(() => 'needs'));
  });

  it('marks running, starting, planning and a working terminal as working', () => {
    const kinds = [
      working,
      chat('queued', { latestRun: run('queued') }),
      chat('planning', { planPhase: 'planning', latestRun: run('running') }),
      chat('sleeping', { latestRun: run('running', { step: 'Sleeping until 14:00' }) }),
      terminal('working'),
      terminal('starting'),
    ];
    expect(kinds.map((kind) => markOf(kind, false))).toEqual(kinds.map(() => 'working'));
  });

  it('marks a finished reply for review until the chat is open', () => {
    expect(markOf(finished, false)).toBe('review');
    expect(markOf(finished, true)).toBe('quiet');
    expect(markOf({ ...finished, unread: false }, false)).toBe('quiet');
  });

  it('marks a failed or interrupted turn and a failed terminal as stopped', () => {
    expect(markOf(failed, false)).toBe('stopped');
    expect(markOf(chat('cut', { latestRun: run('outcome_unknown') }), false)).toBe('stopped');
    expect(markOf(terminal('error'), false)).toBe('stopped');
    expect(markOf(terminal('interrupted'), false)).toBe('stopped');
  });

  it('gives a Spark flag and a shell tab alert the flag, not while a turn runs', () => {
    expect(markOf(flagged, false)).toBe('flag');
    expect(markOf(chat('shell', { shellAlert: 'Build failed' }), false)).toBe('flag');
    expect(markOf({ ...flagged, latestRun: run('running') }, false)).toBe('working');
  });

  it('leaves a chat with nothing going on quiet', () => {
    expect(markOf(chat('idle'), false)).toBe('quiet');
    expect(markOf(terminal('idle'), false)).toBe('quiet');
    expect(markOf(terminal('exited'), false)).toBe('quiet');
    expect(markOf(chat('old', { archivedAt: '2026-11-01T00:00:00.000Z' }), false)).toBe('quiet');
  });

  it('gives a thread the mark of its status', () => {
    const marks = (['needs_you', 'working', 'held', 'ready_for_review', 'done'] as const).map(
      (status) => markOf(sub(status, status), false),
    );
    expect(marks).toEqual(['needs', 'working', 'held', 'review', 'done']);
    expect(markOf(sub('held but failed', 'held', { latestRun: run('failed') }), false)).toBe(
      'held',
    );
  });
});

describe('rollUp', () => {
  it('counts chats and threads by what they are doing, in a fixed order', () => {
    const chats = [
      failed,
      working,
      sub('a', 'working'),
      sub('b', 'held'),
      waiting,
      sub('c', 'ready_for_review'),
      flagged,
      sub('d', 'done'),
      chat('idle'),
    ];
    expect(rollUp(chats, [])).toBe(
      '1 needs you · 2 working · 1 held · 1 ready for review · 1 stopped · 1 flagged',
    );
  });

  it('words several that need you, and says nothing when all is quiet', () => {
    expect(rollUp([waiting, sub('a', 'needs_you')], [])).toBe('2 need you');
    expect(rollUp([chat('idle'), sub('d', 'done')], [])).toBe('');
    expect(rollUp([], [])).toBe('');
  });

  it('stops counting a finished reply once its chat is open', () => {
    expect(rollUp([finished], [])).toBe('1 ready for review');
    expect(rollUp([finished], [finished.id])).toBe('');
  });
});

describe('busyChats', () => {
  it('lists only the chats that need you or are working, in list order', () => {
    const busy = busyChats(
      [chat('idle'), working, failed, sub('a', 'needs_you'), finished, sub('b', 'held'), waiting],
      [],
    );
    expect(busy.map((entry) => [entry.chat.id, entry.mark])).toEqual([
      ['working', 'working'],
      ['a', 'needs'],
      ['waiting', 'needs'],
    ]);
  });

  it('lists a quiet chat as working while one of its threads works', () => {
    const lead = sub('lead', 'done');
    const live = new Map([['lead', { needsYou: 0, working: 2 }]]);
    expect(busyChats([lead, sub('other', 'done')], [], live)).toEqual([
      { chat: lead, mark: 'working', threads: { needsYou: 0, working: 2 } },
    ]);
    expect(busyChats([lead], [], new Map())).toEqual([]);
  });
});

describe('rowStatusText', () => {
  it('says what a waiting chat asks and for how long', () => {
    expect(rowStatusText(waiting, false, NOW)).toBe('Asking permission · Waiting 3m');
    expect(rowStatusText(waiting, false, NOW + 60 * 60_000)).toBe(
      'Asking permission · Waiting 1h 3m',
    );
  });

  it('names the current step of a working chat, and skips a generic one', () => {
    expect(rowStatusText(working, false, NOW)).toBe('Running · Reading files');
    expect(rowStatusText(chat('busy', { latestRun: run('running') }), false, NOW)).toBe('Running');
    expect(rowStatusText(chat('queued', { latestRun: run('queued') }), false, NOW)).toBe(
      'Running · Starting',
    );
  });

  it('gives the stop reason and the finished time', () => {
    expect(rowStatusText(failed, false, NOW)).toBe('Stopped: rate limit reached');
    expect(rowStatusText(finished, false, NOW)).toMatch(/^Finished [^·]+, not opened yet$/);
    expect(rowStatusText(flagged, false, NOW)).toBe('Flagged by Spark · Sent data after reading');
  });

  it('says a usage-limit wait once', () => {
    const until = new Date(NOW + 15 * 60_000).toISOString();
    const held = sub('held-limit', 'working', {
      latestRun: run('queued', { usageWaitUntil: until }),
    });
    const text = rowStatusText(held, false, NOW);
    expect(text).toMatch(/^Working · Waiting for usage limit · resumes at /);
    expect(text.split('Waiting for usage limit')).toHaveLength(2);
  });

  it('says a plan is being written without repeating itself', () => {
    const planning = chat('planning', { planPhase: 'planning', latestRun: run('running') });
    expect(rowStatusText(planning, false, NOW)).toMatch(/^Planning · [^·]+$/);
  });

  it('leads a thread with its status word', () => {
    expect(rowStatusText(sub('held', 'held'), false, NOW)).toBe('Held');
    expect(rowStatusText(sub('done', 'done'), false, NOW)).toBe('Done');
    const busy = sub('busy', 'working', { latestRun: run('running', { step: 'Reading files' }) });
    expect(rowStatusText(busy, false, NOW)).toBe('Working · Reading files');
    const asks = sub('asks', 'needs_you', { ...waiting, id: 'asks' });
    expect(rowStatusText(asks, false, NOW)).toBe('Needs you · Asking permission · Waiting 3m');
  });

  it('says each fact once for a finished thread nobody opened', () => {
    const review = sub('review', 'ready_for_review', { ...finished, id: 'review' });
    expect(rowStatusText(review, false, NOW)).toMatch(
      /^Ready for review · Finished [^·]+, not opened yet$/,
    );
    const done = sub('done', 'done', { ...finished, id: 'done' });
    expect(rowStatusText(done, false, NOW)).toMatch(/^Done · Finished [^·]+, not opened yet$/);
  });

  it('calls an idle chat Quiet and names a terminal session state', () => {
    expect(rowStatusText(chat('idle'), false, NOW)).toBe('Quiet');
    expect(rowStatusText(terminal('working'), false, NOW)).not.toBe('Quiet');
  });
});

describe('tuckDone', () => {
  const live = [sub('a', 'needs_you'), sub('b', 'working')];
  const done = [sub('x', 'done'), sub('y', 'done'), sub('z', 'done')];
  const ids = (chats: readonly ConversationSummary[]) => chats.map((entry) => entry.id);

  it('tucks finished threads behind a count and keeps plan order', () => {
    const subs = [done[0]!, live[0]!, done[1]!, live[1]!, done[2]!];
    const tucked = tuckDone(subs, [], false);
    expect(ids(tucked.shown)).toEqual(['a', 'b']);
    expect(tucked.done).toBe(3);
    const expanded = tuckDone(subs, [], true);
    expect(ids(expanded.shown)).toEqual(['x', 'a', 'y', 'b', 'z']);
    expect(expanded.done).toBe(3);
  });

  it('keeps a finished thread that is open, unread or needs you', () => {
    const subs = [
      ...live,
      done[0]!,
      done[1]!,
      sub('open', 'done'),
      sub('unread', 'done', { unread: true }),
      sub('asks', 'done', { needsInput: true }),
      sub('flag', 'done', { attention: attention('flag') }),
    ];
    const tucked = tuckDone(subs, ['open'], false);
    expect(ids(tucked.shown)).toEqual(['a', 'b', 'open', 'unread', 'asks', 'flag']);
    expect(tucked.done).toBe(2);
  });

  it('shows everything when only finished threads are left, or just one would tuck', () => {
    expect(tuckDone(done, [], false)).toEqual({ shown: done, done: 0 });
    const single = [...live, done[0]!];
    expect(tuckDone(single, [], false)).toEqual({ shown: single, done: 0 });
  });
});

describe('newNote', () => {
  it('says New only when the status does not already say it', () => {
    expect(newNote('Done · Finished 10:43, not opened yet', 'Done')).toBeNull();
    expect(newNote('Stopped: rate limit reached', 'Couldn’t finish')).toBe('New: Couldn’t finish');
    expect(newNote('Needs you · Waiting for you', 'Waiting for you')).toBe('New');
    expect(newNote('Quiet', null)).toBeNull();
  });
});
