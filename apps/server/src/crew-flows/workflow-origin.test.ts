import { describe, expect, it } from 'vitest';
import { workflowRunningNote } from '../workflow/chat-prompt-text.ts';
import { withWorkflowStart, workflowOriginLine } from './workflow-origin.ts';

describe('where a workflow run came from', () => {
  it('says a run the user did not type was not their message', () => {
    expect(workflowOriginLine('schedule')).toBe(
      'Its schedule started it, not a message the user sent.',
    );
    expect(workflowOriginLine('mention')).toBe(
      'The user started it with @ in a message they sent.',
    );
  });

  it('names the source in the note a turn gets while the run works in the background', () => {
    const note = workflowRunningNote({ name: 'Slow check', source: 'agent' });
    expect(note).toContain('"Slow check" is running in the background');
    expect(note).toContain('A chat’s agent started it with spark_workflow, not a message');
  });

  it('labels the message Spark wrote to start a run', () => {
    const start = { source: 'trigger', name: 'Slow\n check', id: 'slow-check' };
    expect(withWorkflowStart('@slow-check', start)).toBe(
      '[Spark wrote this to start the workflow "Slow check": one of its triggers started it. The user did not type it.]\n@slow-check',
    );
  });

  it('labels only the trigger when the user typed a message for the run', () => {
    const start = { source: 'manual', name: 'Slow check', id: 'slow-check' };
    expect(withWorkflowStart('@slow-check Review the last commit.', start)).toBe(
      '[Spark added "@slow-check" to start the workflow "Slow check": the user started it with Run on the Sparks page. The text after it is what the user typed for the run.]\n@slow-check Review the last commit.',
    );
    expect(withWorkflowStart('@slow-check', start)).toContain('The user did not type it.');
  });

  it('leaves other messages as they are', () => {
    expect(withWorkflowStart('hello', null)).toBe('hello');
    expect(withWorkflowStart('hello', { source: 'elsewhere', name: 'X' })).toBe('hello');
  });
});
