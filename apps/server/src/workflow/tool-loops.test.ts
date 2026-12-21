import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../providers/provider.ts';
import {
  LEAD_AGENT,
  NO_LOOP,
  fingerprint,
  repeatNote,
  repeatWhat,
  seeCall,
  seenCallOf,
  type LoopState,
  type Repeat,
  type SeenCall,
} from './tool-loops.ts';

const call = (overrides: Partial<SeenCall> = {}): SeenCall => ({
  kind: 'execute',
  title: 'Run `pnpm test`',
  target: '{"command":"pnpm test"}',
  paths: [],
  failed: true,
  changedFile: false,
  ...overrides,
});

const read = (path: string) =>
  call({ kind: 'read', title: `Read ${path}`, target: path, paths: [path], failed: false });

const changed = call({ kind: 'edit', title: 'Edit a.ts', paths: ['a.ts'], changedFile: true });

function run(calls: readonly SeenCall[], from: LoopState = NO_LOOP) {
  let state = from;
  const repeats: (Repeat | null)[] = [];
  for (const seen of calls) {
    const next = seeCall(state, seen);
    state = next.state;
    repeats.push(next.repeat);
  }
  return { state, repeats };
}

describe('tool loop detection', () => {
  it('flags the third identical call and counts on from there', () => {
    const { repeats } = run([call(), call(), call(), call(), call()]);
    expect(repeats.slice(0, 2)).toEqual([null, null]);
    expect(repeats[2]).toMatchObject({ shape: 'same', count: 3, kind: 'execute' });
    expect(repeats[4]).toMatchObject({ shape: 'same', count: 5 });
    expect(repeatWhat(repeats[4]!)).toBe('same command');
  });

  it('counts the same call even with other calls between', () => {
    const other = read('b.ts');
    const { repeats } = run([call(), other, call(), read('c.ts'), call()]);
    expect(repeats[4]).toMatchObject({ shape: 'same', count: 3 });
  });

  it('does not flag near-identical calls on different paths', () => {
    const { repeats } = run([read('a.ts'), read('b.ts'), read('c.ts'), read('d.ts')]);
    expect(repeats.every((repeat) => repeat === null)).toBe(true);
  });

  it('does not flag the same command when its status differs', () => {
    const { repeats } = run([call(), call({ failed: false }), call(), call({ failed: false })]);
    expect(repeats.every((repeat) => repeat === null)).toBe(true);
  });

  it('treats whitespace and path order as the same call', () => {
    const a = call({ target: 'pnpm   test', paths: ['b.ts', 'a.ts'] });
    const b = call({ target: ' pnpm test ', paths: ['a.ts', 'b.ts', 'a.ts'] });
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it('names a cycle of two to four calls repeated three times in a row', () => {
    const a = read('a.ts');
    const b = call();
    const c = read('c.ts');
    const two = run([a, b, a, b, a, b]).repeats.at(-1);
    expect(two).toMatchObject({ shape: 'cycle', length: 2, count: 3, title: 'Read a.ts' });
    expect(repeatWhat(two!)).toBe('same 2 calls in a loop');
    const three = run([a, b, c, a, b, c, a, b, c]).repeats.at(-1);
    expect(three).toMatchObject({ shape: 'cycle', length: 3, count: 3 });
    const d = read('d.ts');
    const four = run([a, b, c, d, a, b, c, d, a, b, c, d]).repeats.at(-1);
    expect(four).toMatchObject({ shape: 'cycle', length: 4, count: 3 });
  });

  it('keeps counting a cycle as it goes on', () => {
    const a = read('a.ts');
    const b = call();
    const { repeats } = run([a, b, a, b, a, b, a, b]);
    expect(repeats.at(-1)).toMatchObject({ shape: 'cycle', length: 2, count: 4 });
  });

  it('starts over after a call that changed a file', () => {
    const before = run([call(), call()]);
    const reset = seeCall(before.state, changed);
    expect(reset).toEqual({ state: NO_LOOP, repeat: null, progress: true });
    const after = run([call(), call()], reset.state);
    expect(after.repeats).toEqual([null, null]);
    expect(run([call()], after.state).repeats[0]).toMatchObject({ count: 3 });
  });

  it('does not count an edit that changed nothing as progress', () => {
    const noChange = call({ kind: 'edit', title: 'Edit a.ts', paths: ['a.ts'], failed: false });
    const { repeats } = run([noChange, noChange, noChange]);
    expect(repeats[2]).toMatchObject({ shape: 'same', count: 3, kind: 'edit' });
  });
});

describe('finished tool calls', () => {
  const finished = (output: Partial<ProviderOutput & { kind: 'step_finished' }>) =>
    seenCallOf({ kind: 'step_finished', name: 'Run `ls`', tool: true, ...output });

  it('reads only finished tool steps', () => {
    expect(seenCallOf({ kind: 'step_started', name: 'Run `ls`', tool: true })).toBeNull();
    expect(seenCallOf({ kind: 'step_finished', name: 'Thinking' })).toBeNull();
    expect(finished({ toolKind: 'execute', target: 'ls' })).toMatchObject({
      agent: LEAD_AGENT,
      call: { kind: 'execute', target: 'ls', failed: false, changedFile: false },
    });
  });

  it('leaves out waits and sleeping polls', () => {
    expect(finished({ toolKind: 'other', name: 'TaskOutput', waits: true })).toBeNull();
    expect(finished({ toolKind: 'execute', target: 'sleep 60 && gh run view 1' })).toBeNull();
    expect(finished({ toolKind: 'execute', target: 'cd app; sleep 30; gh pr checks' })).toBeNull();
    expect(finished({ toolKind: 'execute', target: 'pnpm test:sleep 3' })).not.toBeNull();
  });

  it('keeps a sub-agent apart from the lead', () => {
    expect(finished({ subagent: 'task-1' })?.agent).toBe('task-1');
  });

  it('counts a changed diff as progress and an unchanged one as not', () => {
    const edit = (oldText: string, newText: string) =>
      finished({ toolKind: 'edit', diffs: [{ path: 'a.ts', oldText, newText }] })?.call;
    expect(edit('a', 'b')).toMatchObject({ changedFile: true, paths: ['a.ts'] });
    expect(edit('a', 'a')?.changedFile).toBe(false);
    expect(finished({ toolKind: 'edit', path: 'a.ts' })?.call.changedFile).toBe(true);
    expect(finished({ toolKind: 'edit', path: 'a.ts', failed: true })?.call.changedFile).toBe(
      false,
    );
    expect(
      finished({ toolKind: 'edit', diffs: [{ path: 'a.ts', withheld: true }] })?.call,
    ).toMatchObject({ changedFile: true });
  });
});

describe('repeat note', () => {
  it('names a repeated command by its command text, not the tool title', () => {
    const terminal = call({ title: 'Terminal', target: '{"command":"cat does-not-exist.txt"}' });
    const { repeats } = run([terminal, terminal, terminal]);
    expect(repeats[2]?.title).toBe('cat does-not-exist.txt');
    expect(repeatNote(repeats[2]!, LEAD_AGENT)).toContain(
      'the same command 3 times: cat does-not-exist.txt,',
    );
    const unknown = call({ title: 'Terminal', target: '' });
    expect(run([unknown, unknown, unknown]).repeats[2]?.title).toBe('Terminal');
  });

  it('names the repeated call and asks for a change of approach', () => {
    const note = repeatNote(
      { shape: 'same', length: 1, count: 3, kind: 'execute', title: 'Run `pnpm test`' },
      LEAD_AGENT,
    );
    expect(note).toBe(
      '## Note from Spark\nYou have repeated the same command 3 times: Run `pnpm test`, with no file changed in between.\nChange your approach, or say why repeating it is needed.',
    );
  });

  it('speaks of a sub-agent and of a cycle', () => {
    const note = repeatNote(
      { shape: 'cycle', length: 2, count: 3, kind: 'read', title: 'Read a.ts' },
      'task-1',
    );
    expect(note).toContain('A sub-agent has repeated the same 2 tool calls 3 times in a row');
  });
});
