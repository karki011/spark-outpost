import { describe, expect, it } from 'vitest';
import {
  campThreadStatus,
  type ConversationSummary,
  type Project,
  type RunStatus,
} from '@spark-outpost/contracts';
import { campRows, campView } from './camp-groups.ts';
import { busyChats, campHomeMark, rollUp } from './row-mark.ts';
import { activeGroups } from './sidebar-groups.ts';
import type { NativeTerminalSession } from '@spark-outpost/contracts';

const CAMP_ID = 'c0000000-0000-4000-8000-000000000001';

const camp: Project = {
  id: 'web',
  name: 'storefront',
  rootPath: '/code/storefront',
  displayPath: '~/code/storefront',
  createdAt: '2026-11-01T00:00:00.000Z',
  commandAllowlist: [],
  campConversationId: CAMP_ID,
};

const run = (status: 'running' | 'succeeded' | 'failed') => ({
  id: 'r0000000-0000-4000-8000-000000000001',
  status,
  error: null,
  step: null,
  provider: null,
  progress: null,
});

const chat = (id: string, extra: Partial<ConversationSummary> = {}): ConversationSummary => ({
  id,
  title: id,
  updatedAt: '2026-11-20T10:00:00.000Z',
  projectIds: ['web'],
  latestRun: run('succeeded'),
  archivedAt: null,
  pinnedAt: null,
  pinnedOrder: null,
  projectOrder: null,
  unread: false,
  needsInput: false,
  attention: null,
  titleSource: 'message',
  category: null,
  ...extra,
});

const view = (
  chats: ConversationSummary[],
  doneShown = false,
  openIds: string[] = [],
  hidden = new Set<string>(),
) =>
  campView(activeGroups(chats, [camp]), {
    openIds,
    doneShown: () => doneShown,
    hidden,
  });

const listed = (result: ReturnType<typeof view>) =>
  result.groups.groups[0]?.chats.map((each) => each.id);

describe('campThreadStatus', () => {
  it('keeps the status Spark gave a thread', () => {
    const thread = chat('a', { thread: { position: 0, status: 'held' } });
    expect(campThreadStatus(thread)).toBe('held');
  });

  it('words a chat the user started from its own run', () => {
    expect(campThreadStatus(chat('a', { latestRun: run('running') }))).toBe('working');
    expect(campThreadStatus(chat('a', { latestRun: run('failed') }))).toBe('needs_you');
    expect(campThreadStatus(chat('a', { needsInput: true }))).toBe('needs_you');
    expect(campThreadStatus(chat('a', { pullRequest: 'draft' }))).toBe('ready_for_review');
    expect(campThreadStatus(chat('a', { pullRequest: 'merged' }))).toBe('done');
    expect(campThreadStatus(chat('a', { latestRun: null }))).toBe('held');
  });
});

describe('campThreadStatus for a Terminal session', () => {
  const session = (state: NativeTerminalSession['state']) =>
    chat('t', {
      sessionType: 'terminal',
      latestRun: null,
      terminal: {
        id: '00000000-0000-4000-8000-000000000004',
        conversationId: 't',
        provider: 'claude',
        state,
        cwd: '/work',
        label: 'Claude Code',
        updatedAt: '2026-11-20T10:00:00.000Z',
        resumeAvailable: true,
        runId: null,
        observation: 'hooks',
        reason: null,
        agentMode: null,
      },
    });

  it('takes its status from the session state, not from a run', () => {
    expect(campThreadStatus(session('working'))).toBe('working');
    expect(campThreadStatus(session('waiting_for_permission'))).toBe('needs_you');
    expect(campThreadStatus(session('waiting_for_input'))).toBe('needs_you');
    expect(campThreadStatus(session('error'))).toBe('needs_you');
    expect(campThreadStatus(session('exited'))).toBe('done');
  });

  it('trusts the run while the session state is unknown, so it never reads done early', () => {
    const run = (status: RunStatus, needsYou: string | null = null): ConversationSummary => ({
      ...session('unknown'),
      latestRun: {
        id: '00000000-0000-4000-8000-000000000005',
        status,
        error: null,
        step: null,
        provider: null,
        progress: null,
        needsYou,
      },
    });
    expect(campThreadStatus(run('running'))).toBe('working');
    expect(campThreadStatus(run('running', 'Trust this folder?'))).toBe('needs_you');
    expect(campThreadStatus(session('unknown'))).toBe('working');
  });

  it('is ready for review once its pull request is open', () => {
    expect(campThreadStatus({ ...session('exited'), pullRequest: 'open' })).toBe(
      'ready_for_review',
    );
  });
});

describe('campView', () => {
  it('takes the camp conversation out of the threads and keeps its own title', () => {
    const own = chat(CAMP_ID, { title: 'Invoice overhaul', pinnedAt: 'x' });
    const result = view([own, chat('a')]);
    const shown = result.camps.get('web');
    expect(shown?.conversation?.title).toBe('Invoice overhaul');
    expect(shown?.threads.map((each) => each.id)).toEqual(['a']);
    expect(listed(result)).toEqual(['a']);
  });

  it('keeps a camp conversation that has no title yet as it is', () => {
    const own = chat(CAMP_ID, { title: 'New chat' });
    expect(view([own]).camps.get('web')?.conversation?.title).toBe('New chat');
  });

  it('names a chat that has threads as a lead, and still gives it a status word', () => {
    const lead = chat('lead', { latestRun: run('running') });
    const piece = chat('piece', { parent: { id: 'lead', title: 'lead' } });
    const plainChat = chat('plain');
    const shown = view([lead, piece, plainChat]).camps.get('web');

    const row = (id: string) => shown?.threads.find((each) => each.id === id);
    expect(shown?.leads).toEqual(new Set(['lead']));
    expect(row('lead')?.thread?.status).toBe('working');
    expect(row('plain')?.thread?.status).toBe('done');
    expect(row('piece')?.thread?.status).toBeDefined();
  });

  it('keeps a lead out of the done fold, however quiet it is', () => {
    const lead = chat('lead');
    const piece = chat('piece', { parent: { id: 'lead', title: 'lead' } });
    const quiet = [chat('q1'), chat('q2'), chat('q3')];
    const shown = listed(view([lead, piece, ...quiet]));

    expect(shown).toContain('lead');
    expect(shown).not.toContain('q1');
  });

  it('leaves a hidden thread out of the rows but not out of the roll-up', () => {
    const lead = chat('lead');
    const piece = chat('piece', {
      parent: { id: 'lead', title: 'lead' },
      thread: { position: 0, status: 'needs_you' },
    });
    const result = view([lead, piece], false, [], new Set(['piece']));
    const shown = result.camps.get('web');

    expect(listed(result)).toEqual(['lead']);
    expect(shown?.count).toBe(1);
    expect(rollUp(shown?.threads ?? [], [])).toContain('1 needs you');
    const live = new Map([['lead', { needsYou: 1, working: 0 }]]);
    expect(busyChats(shown?.rows ?? [], [], live)).toMatchObject([
      { chat: { id: 'lead' }, mark: 'needs', threads: { needsYou: 1 } },
    ]);
  });

  it('gives every other chat in the camp a status word', () => {
    const result = view([chat('a', { latestRun: run('running') })]);
    expect(result.camps.get('web')?.threads[0]?.thread?.status).toBe('working');
  });

  it('tucks done threads from the second one until the fold is opened', () => {
    const chats = [chat('a'), chat('b'), chat('c', { latestRun: run('running') })];
    const tucked = view(chats);
    expect(listed(tucked)).toEqual(['c']);
    expect(tucked.camps.get('web')?.tucked).toBe(2);
    expect(listed(view(chats, true))).toEqual(['a', 'b', 'c']);
  });

  it('keeps an open, unread or pinned done thread out of the fold', () => {
    const chats = [
      chat('a'),
      chat('b'),
      chat('open'),
      chat('new', { unread: true }),
      chat('pin', { pinnedAt: '2026-11-20T10:00:00.000Z' }),
      chat('busy', { latestRun: run('running') }),
    ];
    expect(listed(view(chats, false, ['open']))).toEqual(['pin', 'open', 'new', 'busy']);
  });

  it('serves the shown rows by id for the list', () => {
    const own = chat(CAMP_ID, { title: 'Invoice overhaul' });
    const rows = campRows(view([own, chat('a')]).camps);
    expect([...rows.keys()]).toEqual([CAMP_ID, 'a']);
    expect(rows.get('a')?.thread?.status).toBe('done');
  });
});

describe('a folded camp', () => {
  it('still lists a running lead among its busy chats', () => {
    const lead = chat('lead', { latestRun: run('running') });
    const piece = chat('piece', { parent: { id: 'lead', title: 'lead' } });
    const shown = view([lead, piece]).camps.get('web');

    const busy = busyChats(shown?.rows ?? [], []);
    expect(busy.map((each) => each.chat.id)).toContain('lead');
    expect(rollUp(shown?.threads ?? [], [])).toContain('working');
  });
});

describe('campHomeMark', () => {
  it('keeps live marks and never marks the camp conversation for review', () => {
    expect(campHomeMark('review')).toBe('quiet');
    expect(campHomeMark('done')).toBe('quiet');
    expect(campHomeMark('needs')).toBe('needs');
    expect(campHomeMark('working')).toBe('working');
  });
});
