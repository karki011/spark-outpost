import { describe, expect, it } from 'vitest';
import { testRecord } from './test-agent.ts';

describe('what a failed test says', () => {
  const notAcp = { problem: 'not_acp', message: 'Check the arguments.' } as const;

  it('sends the user to the maker when Spark set the arguments', () => {
    expect(testRecord(notAcp, 'registry').message).toContain('Ask its maker');
    expect(testRecord(notAcp, 'command').message).toBe('Check the arguments.');
  });

  it('keeps every other message', () => {
    const other = { problem: 'cannot_run', message: 'It isn’t a program.' } as const;
    expect(testRecord(other, 'registry').message).toBe('It isn’t a program.');
  });
});
