import { describe, expect, it } from 'vitest';
import {
  applySparkEdits,
  editableFields,
  sparkActionQuestion,
  sparkActionSchema,
} from './spark-actions.ts';
import {
  startThreadsActionSchema,
  threadActionAuditFacts,
  threadPlacement,
  threadsStartedActivitySchema,
  type PlannedThread,
  type StartThreadsAction,
} from './start-threads-action.ts';

const PARENT = { id: '10000000-0000-4000-8000-000000000000', title: 'Checkout rework' };
const API = '20000000-0000-4000-8000-000000000001';
const WEB = '20000000-0000-4000-8000-000000000002';
const DOCS = '20000000-0000-4000-8000-000000000003';
const PROJECT = { id: '30000000-0000-4000-8000-000000000000', name: 'shop' };

function piece(conversationId: string, title: string, plan: Partial<PlannedThread> = {}) {
  return {
    conversationId,
    title,
    task: `Build ${title}.`,
    project: PROJECT,
    provider: 'claude',
    agentName: 'Claude',
    model: 'sonnet',
    effort: 'medium',
    agentMode: 'auto',
    level: 'full-auto',
    sameAsParent: true,
    stackedOn: null,
    startsAfter: [],
    ...plan,
  } satisfies PlannedThread;
}

const action: StartThreadsAction = {
  action: 'start_threads',
  parent: PARENT,
  pieces: [
    piece(API, 'Orders API'),
    piece(WEB, 'Orders page', { stackedOn: API }),
    piece(DOCS, 'Docs', { startsAfter: [API, WEB] }),
  ],
};

describe('the start_threads action', () => {
  it('is a Spark action that needs at least one piece and has no upper limit', () => {
    expect(sparkActionSchema.parse(action)).toEqual(action);
    const many = Array.from({ length: 40 }, (_, index) =>
      piece(`40000000-0000-4000-8000-0000000000${String(index).padStart(2, '0')}`, `P${index}`),
    );
    expect(startThreadsActionSchema.safeParse({ ...action, pieces: many }).success).toBe(true);
    expect(startThreadsActionSchema.safeParse({ ...action, pieces: [] }).success).toBe(false);
  });

  it('asks with the number of threads', () => {
    expect(sparkActionQuestion(action)).toBe('Start 3 threads?');
    expect(sparkActionQuestion({ ...action, pieces: [piece(API, 'Orders API')] })).toBe(
      'Start 1 thread?',
    );
  });

  it('says where each piece starts by piece number', () => {
    const [api, web, docs] = action.pieces;
    expect(threadPlacement(api!, action.pieces)).toBe('New branch');
    expect(threadPlacement(web!, action.pieces)).toBe('Stacked on 1');
    expect(threadPlacement(docs!, action.pieces)).toBe('Starts after 1, 2');
  });

  it('lets the card change model and effort per piece and nothing else', () => {
    expect(editableFields('start_threads')).toEqual(['threads']);
    const edited = applySparkEdits(action, {
      title: 'Ignored',
      threads: [
        { id: WEB, model: 'opus', effort: 'high' },
        { id: DOCS, effort: null },
      ],
    });
    if (edited.action !== 'start_threads') throw new Error('The action changed kind.');
    expect(edited.pieces[0]).toEqual(action.pieces[0]);
    expect(edited.pieces[1]).toMatchObject({
      title: 'Orders page',
      model: 'opus',
      effort: 'high',
      sameAsParent: false,
      agentMode: 'auto',
    });
    expect(edited.pieces[2]).toMatchObject({ model: 'sonnet', effort: null });
    expect(applySparkEdits(action, null)).toEqual(action);
  });

  it('is audited without the task text', () => {
    expect(JSON.stringify(threadActionAuditFacts(action))).not.toContain('Build Orders');
    expect(threadActionAuditFacts(action)).toMatchObject({
      parent: PARENT,
      pieces: [{ title: 'Orders API', model: 'sonnet' }, { stackedOn: API }, {}],
    });
  });
});

describe('the stop_thread action', () => {
  it('names the thread in its question and has nothing to edit', () => {
    const stop = {
      action: 'stop_thread',
      parent: PARENT,
      thread: { id: API, title: 'Orders API' },
    };
    expect(sparkActionQuestion(sparkActionSchema.parse(stop))).toBe('Stop “Orders API”?');
    expect(editableFields('stop_thread')).toEqual([]);
  });
});

describe('the started line of a parent turn', () => {
  it('lists the threads, which are held, and what did not start', () => {
    const line = {
      threads: [
        { id: API, title: 'Orders API', held: false },
        { id: WEB, title: 'Orders page', held: true },
      ],
      notStarted: [{ title: 'Docs', reason: 'That project no longer exists.' }],
    };
    expect(threadsStartedActivitySchema.parse(line)).toEqual(line);
  });
});
