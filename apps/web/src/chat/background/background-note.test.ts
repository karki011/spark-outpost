import { describe, expect, it } from 'vitest';
import type { BackgroundTask, BackgroundWait } from '@spark-outpost/contracts';
import { backgroundNote } from './background-note.ts';

const LONG = `P=/tmp/venv/bin; export FEATURE=entities REGION=us-east-1 ${'x'.repeat(260)}`;

function task(id: string, command: string, state: BackgroundTask['state'] = 'running') {
  return {
    id,
    title: command.slice(0, 300),
    command,
    state,
    canStop: true,
    hasOutput: true,
    startedAt: 1,
  } satisfies BackgroundTask;
}

function wait(names: string[], extra: Partial<BackgroundWait> = {}): BackgroundWait {
  return { agents: 0, tasks: names.length, names, ...extra };
}

describe('backgroundNote', () => {
  it('shows nothing when the background list already shows every running task', () => {
    const tasks = [task('a', LONG), task('b', 'until [ -s /tmp/out ]; do sleep 5; done')];
    const names = [LONG.slice(0, 200), 'until [ -s /tmp/out ]; do sleep 5; done'];
    expect(backgroundNote(wait(names), tasks)).toBeNull();
  });

  it('keeps names the list does not show', () => {
    const tasks = [task('a', 'pnpm test')];
    expect(backgroundNote(wait(['pnpm test', 'pnpm build']), tasks)).toEqual(
      wait(['pnpm build'], { tasks: 2 }),
    );
  });

  it('keeps the note for agents and sleeps, without the listed names', () => {
    const tasks = [task('a', 'pnpm test')];
    expect(backgroundNote(wait(['pnpm test'], { agents: 1 }), tasks)?.names).toEqual([]);
    expect(backgroundNote(wait(['pnpm test'], { wakesAt: 9 }), tasks)).not.toBeNull();
  });

  it('keeps a name that only starts with a listed title', () => {
    const tasks = [task('a', 'pnpm test')];
    expect(backgroundNote(wait(['pnpm test:e2e'], { tasks: 2 }), tasks)?.names).toEqual([
      'pnpm test:e2e',
    ]);
  });

  it('keeps the note when no background list is shown', () => {
    expect(backgroundNote(wait(['pnpm test']), [])).toEqual(wait(['pnpm test']));
  });

  it('keeps the note when more tasks run than the list shows running', () => {
    const tasks = [task('a', 'pnpm test')];
    expect(backgroundNote(wait(['pnpm test'], { tasks: 2 }), tasks)).not.toBeNull();
  });
});
