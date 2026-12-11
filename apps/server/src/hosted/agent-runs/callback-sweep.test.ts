import { describe, expect, it } from 'vitest';
import type { AgentRunView } from '@spark-outpost/contracts';
import { dueEvent } from './callback-sweep.ts';

const RUN = '01a26722-0229-73a5-ac38-c153acb803ee';
const CARD = '01a26722-0229-73a5-ac38-c153acb803ef';

function view(change: Partial<AgentRunView> = {}): AgentRunView {
  return {
    runId: RUN,
    status: 'working',
    working: true,
    pendingCards: [],
    branch: null,
    prUrl: null,
    prState: null,
    publish: 'keep',
    summary: null,
    ...change,
  };
}

describe('which callback a run is due', () => {
  it('sends nothing while it works quietly', () => {
    expect(dueEvent(view(), 'r1', null)).toBeNull();
  });

  it('says when a card waits, once per set of cards', () => {
    const waiting = view({ status: 'needs_you', pendingCards: [{ id: CARD, title: 'Run npm' }] });
    const due = dueEvent(waiting, 'r1', null);
    expect(due?.event).toBe('run.needs_you');
    expect(dueEvent(waiting, 'r1', due!.key)).toBeNull();
  });

  it('names how a run ended', () => {
    expect(dueEvent(view({ working: false, status: 'done' }), 'r1', null)?.event).toBe(
      'run.finished',
    );
    expect(dueEvent(view({ working: false, status: 'failed' }), 'r1', null)?.event).toBe(
      'run.failed',
    );
    expect(dueEvent(view({ working: false, status: 'stopped' }), 'r1', null)?.event).toBe(
      'run.stopped',
    );
  });

  it('sends a pull request address once while the run still works', () => {
    const opened = view({ prUrl: 'https://github.com/team/app/pull/7', prState: 'open' });
    const due = dueEvent(opened, 'r1', null);
    expect(due?.event).toBe('run.pull_request');
    expect(dueEvent(opened, 'r1', due!.key)).toBeNull();
  });

  it('sends again for the next turn of the same run', () => {
    const ended = view({ working: false, status: 'done' });
    const first = dueEvent(ended, 'r1', null);
    expect(dueEvent(ended, 'r2', first!.key)?.event).toBe('run.finished');
  });
});
