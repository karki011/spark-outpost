import { describe, expect, it } from 'vitest';
import { STARTING } from './turn-mood.ts';
import {
  agentWaitLabel,
  backgroundStep,
  leadStep,
  STARTING_LABEL,
  type LeadInput,
} from './live-label.ts';

const command = (status: 'running' | 'completed', description: string | null = null) => ({
  status,
  description,
  command: 'python3 -c "import time; time.sleep(9)"',
  startedAt: '2026-10-29T10:00:00.000Z',
});

const none: LeadInput = { subagents: [], commands: [], steps: [], publishing: null };

describe('leadStep', () => {
  it('names a working sub-agent first, then the running command with its start', () => {
    expect(leadStep({ ...none, subagents: [{ state: 'working' }] }).label).toBe('Running agent');
    expect(
      leadStep({ ...none, subagents: [{ state: 'working' }, { state: 'working' }] }).label,
    ).toBe('Running 2 agents');
    expect(
      leadStep({ ...none, subagents: [{ state: 'done' }], commands: [command('running')] }),
    ).toEqual({
      label: 'Running python3…',
      since: Date.parse('2026-10-29T10:00:00.000Z'),
      repeatsRow: true,
    });
    expect(leadStep({ ...none, commands: [command('running', 'Wait for the build')] }).label).toBe(
      'Wait for the build',
    );
  });

  it('names the open step and when it started', () => {
    const steps = [
      { name: 'Read `a.ts`', done: true, startedAt: 1 },
      { name: 'Changing Jira', done: false, startedAt: 5 },
    ];
    expect(leadStep({ ...none, steps })).toEqual({ label: 'Changing Jira', since: 5 });
  });

  it('carries the streaming thought of an open Thinking step, and nothing for other steps', () => {
    const thinking = { name: 'Thinking', done: false, startedAt: 3, thought: '  Check the tests ' };
    expect(leadStep({ ...none, steps: [thinking] })).toEqual({
      label: 'Thinking',
      since: 3,
      thought: 'Check the tests',
    });
    expect(leadStep({ ...none, steps: [{ ...thinking, thought: ' ' }] })).toEqual({
      label: 'Thinking',
      since: 3,
    });
    expect(leadStep({ ...none, steps: [{ ...thinking, name: 'Read `a.ts`' }] }).thought).toBe(
      undefined,
    );
  });

  it('says Publishing after the reply and Thinking when nothing is open', () => {
    const steps = [{ name: 'Read `a.ts`', done: true }];
    expect(leadStep({ ...none, steps, publishing: { since: 9 } })).toEqual({
      label: 'Publishing',
      since: 9,
    });
    expect(leadStep({ ...none, commands: [command('completed')], steps })).toEqual({
      label: 'Thinking',
      since: null,
    });
  });

  it('says Starting until the prompt is sent, then waits for the agent with its own clock', () => {
    expect(leadStep({ ...none, starting: true, outputAt: 4 })).toEqual({
      label: 'Starting',
      since: null,
      before: 'prompt',
      quietSince: 4,
    });
    const prompt = { agent: 'My agent', since: 7_000 };
    expect(leadStep({ ...none, starting: true, prompt, outputAt: 7_000 })).toEqual({
      label: 'Waiting for My agent',
      since: 7_000,
      before: 'reply',
      quietSince: 7_000,
    });
    expect(STARTING_LABEL.toLowerCase()).toBe(STARTING);
    expect(agentWaitLabel('Codex')).toBe('Waiting for Codex');
  });

  it('shows an open step, a running command or the reply over the wait', () => {
    const waiting = { ...none, starting: true, prompt: { agent: 'Claude', since: 1 } };
    const open = [{ name: 'Recalled 2 earlier messages', done: false, startedAt: 3 }];
    expect(leadStep({ ...waiting, steps: open }).label).toBe('Recalled 2 earlier messages');
    expect(leadStep({ ...waiting, commands: [command('running')] }).before).toBeUndefined();
    expect(leadStep({ ...waiting, writing: true })).toEqual({ label: 'Writing', since: null });
    expect(leadStep({ ...waiting, prompt: null, starting: false }).label).toBe('Thinking');
  });

  it('marks a quiet Thinking line from the last output, never a step that is doing something', () => {
    expect(leadStep({ ...none, outputAt: 40 })).toEqual({
      label: 'Thinking',
      since: null,
      quietSince: 40,
    });
    const thinking = { name: 'Thinking', done: false, startedAt: 3 };
    expect(leadStep({ ...none, steps: [thinking], outputAt: 40 }).quietSince).toBe(40);
    const reading = { name: 'Read `a.ts`', done: false, startedAt: 5 };
    expect(leadStep({ ...none, steps: [reading], outputAt: 40 })).toEqual({
      label: 'Read a.ts',
      since: 5,
    });
    expect(leadStep({ ...none, commands: [command('running')], outputAt: 40 }).quietSince).toBe(
      undefined,
    );
    expect(leadStep(none)).toEqual({ label: 'Thinking', since: null });
  });

  it('says Writing while reply text streams, also over an open Thinking step, never over a tool', () => {
    expect(leadStep({ ...none, writing: true })).toEqual({ label: 'Writing', since: null });
    const thinking = { name: 'Thinking', done: false, startedAt: 3 };
    expect(leadStep({ ...none, steps: [thinking], writing: true }).label).toBe('Writing');
    const reading = { name: 'Read `a.ts`', done: false, startedAt: 4 };
    expect(leadStep({ ...none, steps: [reading], writing: true }).label).toBe('Read a.ts');
    expect(leadStep({ ...none, publishing: { since: 9 }, writing: true }).label).toBe('Publishing');
    expect(leadStep({ ...none, commands: [command('running')], writing: true }).label).toBe(
      'Running python3…',
    );
  });

  it('names the Sparks the turn waits on when it has no step of its own', () => {
    expect(leadStep({ ...none, sparks: ['Docs'], outputAt: 40 })).toEqual({
      label: 'Waiting on Docs',
      since: null,
      onSparks: true,
    });
    expect(leadStep({ ...none, sparks: ['Docs', 'Ops'] }).label).toBe('Waiting on Docs and Ops');
    expect(leadStep({ ...none, sparks: ['Docs', 'Ops', 'Scope'] }).label).toBe(
      'Waiting on 3 Sparks',
    );
    const reading = { name: 'Read `a.ts`', done: false, startedAt: 5 };
    expect(leadStep({ ...none, sparks: ['Docs'], steps: [reading] }).label).toBe('Read a.ts');
  });
});

describe('backgroundStep', () => {
  const two = [
    { state: 'running', startedAt: 900 },
    { state: 'running', startedAt: 400 },
  ] as const;

  it('counts the running background tasks and times them from the first one', () => {
    expect(
      backgroundStep(0, [
        { state: 'running', startedAt: 900 },
        { state: 'completed', startedAt: 100 },
      ]),
    ).toEqual({ label: 'Waiting on 1 background task', since: 900 });
    expect(backgroundStep(0, two)).toEqual({
      label: 'Waiting on 2 background tasks',
      since: 400,
    });
  });

  it('names only the tasks the agent says it waits on', () => {
    expect(backgroundStep(1, two)?.label).toBe('Waiting on 1 background task');
    expect(backgroundStep(2, two)?.label).toBe('Waiting on 2 background tasks');
  });

  it('gives no label once nothing in the background is running', () => {
    expect(backgroundStep(1, [])).toBeNull();
    expect(backgroundStep(1, [{ state: 'completed', startedAt: 100 }])).toBeNull();
  });
});

describe('a repeating run', () => {
  it('keeps the repeating note on whatever the lead is doing', () => {
    const repeating = 'Repeating · same command 5 times';
    expect(leadStep({ ...none, repeating })).toEqual({ label: 'Thinking', since: null, repeating });
    expect(leadStep({ ...none, repeating: null })).toEqual({ label: 'Thinking', since: null });
  });
});
