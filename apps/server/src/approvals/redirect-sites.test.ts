import { describe, expect, it, vi } from 'vitest';
import * as commands from './commands.ts';
import { placedWriteTargets } from './write-targets.ts';

vi.mock('./commands.ts', async (original) => {
  const actual = await original<typeof commands>();
  return { ...actual, resolveCommandPath: vi.fn(actual.resolveCommandPath) };
});

describe('a redirect target written many times', () => {
  it.each([200, 2000])('is resolved once per place, not once per pair: x%i', (count) => {
    const command = 'echo hi > x; '.repeat(count);
    vi.mocked(commands.resolveCommandPath).mockClear();
    expect(placedWriteTargets(command, '/repo', '/home').known).toEqual(['/repo/x']);
    expect(vi.mocked(commands.resolveCommandPath).mock.calls.length).toBeLessThanOrEqual(count);
  });

  it('is still placed in each directory it is written from', () => {
    const command = 'echo hi > x; cd sub && echo hi > x; cd /etc; echo hi > x';
    expect(placedWriteTargets(command, '/repo', '/home').known).toEqual(
      expect.arrayContaining(['/repo/x', '/repo/sub/x', '/etc/x']),
    );
  });
});
