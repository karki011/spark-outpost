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
    expect(withWorkflowStart('@slow-check', { source: 'trigger', name: 'Slow\n check' })).toBe(
      '[Spark wrote this to start the workflow "Slow check": one of its triggers started it. The user did not type it.]\n@slow-check',
    );
  });

  it('leaves other messages as they are', () => {
    expect(withWorkflowStart('hello', null)).toBe('hello');
    expect(withWorkflowStart('hello', { source: 'elsewhere', name: 'X' })).toBe('hello');
  });
});
