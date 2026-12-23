import { describe, expect, it } from 'vitest';
import { dispatchRunSignal, onRunSignal } from '../persistence/run-signals.ts';
import { watchModeRequests } from './mode-requests.ts';

function fakeRequests(state: { mode: string | null }) {
  return { requestedMode: async () => state.mode, onSignal: onRunSignal };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('watchModeRequests', () => {
  it('gives a request made before anyone subscribed to the first subscriber, once', async () => {
    const state = { mode: null as string | null };
    const watch = watchModeRequests(fakeRequests(state), 'run-1', 60_000);
    await settle();
    state.mode = 'plan';
    dispatchRunSignal('run-1');
    await settle();
    const first: string[] = [];
    const second: string[] = [];
    watch.subscribe((mode) => first.push(mode));
    watch.subscribe((mode) => second.push(mode));
    expect(first).toEqual(['plan']);
    expect(second).toEqual([]);
    state.mode = 'auto';
    dispatchRunSignal('run-1');
    await settle();
    expect(first).toEqual(['plan', 'auto']);
    expect(second).toEqual(['auto']);
    watch.dispose();
  });

  it('treats the mode already on the run when watching starts as applied', async () => {
    const state = { mode: 'plan' as string | null };
    const watch = watchModeRequests(fakeRequests(state), 'run-2', 60_000);
    await settle();
    const heard: string[] = [];
    watch.subscribe((mode) => heard.push(mode));
    dispatchRunSignal('run-2');
    await settle();
    expect(heard).toEqual([]);
    watch.dispose();
  });

  it('settles only once a mode requested a moment ago has been applied', async () => {
    const state = { mode: null as string | null };
    const watch = watchModeRequests(fakeRequests(state), 'run-3', 60_000);
    let applied = '';
    watch.subscribe(async (mode) => {
      await settle();
      applied = mode;
    });
    await watch.settled();
    state.mode = 'manual';
    await watch.settled();
    expect(applied).toBe('manual');
    watch.dispose();
  });

  it('waits for a mode chosen while the check it started was already reading', async () => {
    let mode: string | null = null;
    const answers: (() => void)[] = [];
    const requestedMode = () => {
      const read = mode;
      return new Promise<string | null>((resolve) => answers.push(() => resolve(read)));
    };
    const watch = watchModeRequests({ requestedMode, onSignal: onRunSignal }, 'run-4', 60_000);
    const answerNext = async () => {
      await settle();
      answers.shift()!();
    };
    let applied = '';
    watch.subscribe((next) => (applied = next));
    await answerNext();
    const settled = watch.settled().then(() => applied);
    await settle();
    mode = 'manual';
    dispatchRunSignal('run-4');
    await answerNext();
    await answerNext();
    expect(await settled).toBe('manual');
    watch.dispose();
  });
});
