import { describe, expect, it } from 'vitest';
import { withAgentNote } from './agent-note.ts';
import { revertNote } from './revert-note.ts';
import type { RunInput } from './run-input.ts';

describe('the note about reverted files', () => {
  it('groups paths by the run they were reverted from', () => {
    expect(
      revertNote([
        { runNumber: 1, path: 'a.ts', skipped: false },
        { runNumber: 1, path: 'b.ts', skipped: false },
        { runNumber: 3, path: 'c.ts', skipped: false },
      ]),
    ).toBe(
      'The user reverted these files to how they were before run 1: a.ts, b.ts.\n' +
        'The user reverted these files to how they were before run 3: c.ts.\n' +
        'Re-read them before editing.',
    );
  });

  it('names the files a whole-run revert left because they changed after the run', () => {
    expect(
      revertNote([
        { runNumber: 2, path: 'a.ts', skipped: false },
        { runNumber: 2, path: 'b.ts', skipped: true },
        { runNumber: 2, path: 'c.ts', skipped: true },
      ]),
    ).toBe(
      'The user reverted these files to how they were before run 2: a.ts.\n' +
        'These files changed after run 2 and were left as they are: b.ts, c.ts.\n' +
        'Re-read them before editing.',
    );
  });

  it('goes before the message, after any earlier note, and never before a slash command', () => {
    const input = { prompt: 'Fix it', followUp: 'Compacted.\n\nFix it' } as RunInput;
    expect(withAgentNote(input, 'Reverted.').followUp).toBe('Reverted.\n\nCompacted.\n\nFix it');
    const compacted = withAgentNote({ prompt: 'Fix it' } as RunInput, 'Compacted.\n\nPR #12');
    expect(withAgentNote(compacted, 'Reverted.').followUp).toBe(
      'Reverted.\n\nCompacted.\n\nPR #12\n\nFix it',
    );
    const command = { prompt: ' /compact' } as RunInput;
    expect(withAgentNote(command, 'Reverted.')).toBe(command);
  });
});
