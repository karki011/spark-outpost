import { describe, expect, it } from 'vitest';
import { testMessage } from './test-agent.ts';

describe('what a failed test says', () => {
  const notAcp = { problem: 'not_acp', message: 'Check the arguments.' } as const;

  it('sends the user to the maker when Spark set the arguments', () => {
    expect(testMessage(notAcp, 'registry')).toContain('Ask its maker');
    expect(testMessage(notAcp, 'command')).toBe('Check the arguments.');
  });

  it('keeps every other message', () => {
    const other = { problem: 'cannot_run', message: 'It isn’t a program.' } as const;
    expect(testMessage(other, 'registry')).toBe('It isn’t a program.');
  });
});
