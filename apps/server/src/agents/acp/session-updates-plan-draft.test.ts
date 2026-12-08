import { describe, expect, it } from 'vitest';
import { createUpdateMapper } from './session-updates.ts';

describe('a plan file the agent writes', () => {
  it('reports a plan file the agent wrote as a draft, once per text', () => {
    const mapper = createUpdateMapper();
    const write = (toolCallId: string, content: string, file = '/h/.claude/plans/a.md') =>
      mapper.map({
        sessionUpdate: 'tool_call',
        toolCallId,
        title: 'Write',
        kind: 'edit',
        rawInput: { file_path: file, content },
      });
    const drafts = (outputs: ReturnType<typeof write>) =>
      outputs.filter((output) => output.kind === 'plan_draft');

    expect(drafts(write('a', '1. First'))).toEqual([{ kind: 'plan_draft', plan: '1. First' }]);
    expect(drafts(write('b', '1. First'))).toEqual([]);
    expect(drafts(write('c', '1. First\n2. Second'))).toEqual([
      { kind: 'plan_draft', plan: '1. First\n2. Second' },
    ]);
    expect(drafts(write('d', 'notes', '/repo/src/notes.md'))).toEqual([]);
  });
});
