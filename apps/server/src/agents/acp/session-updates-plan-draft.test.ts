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

describe('a plan file the agent edits', () => {
  const edit = (mapper: ReturnType<typeof createUpdateMapper>, id: string, file: string) => {
    mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: id,
      title: `Edit ${file}`,
      kind: 'edit',
      locations: [{ path: file }],
      rawInput: { file_path: file, old_string: 'a', new_string: 'b' },
    });
    return mapper.map({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'completed' });
  };
  const changed = (outputs: ReturnType<typeof edit>) =>
    outputs.filter((output) => output.kind === 'plan_file_changed');

  it('says the plan file changed once the edit finishes, so Spark can read it again', () => {
    const mapper = createUpdateMapper();
    expect(changed(edit(mapper, 'a', '/repo/.spark/plans/swift-clock.md'))).toEqual([
      { kind: 'plan_file_changed', path: '/repo/.spark/plans/swift-clock.md' },
    ]);
    expect(changed(edit(mapper, 'b', '/repo/src/notes.md'))).toEqual([]);
  });
});
