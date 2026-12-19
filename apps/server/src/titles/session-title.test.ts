import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SESSION_NAME } from '../agents/acp/session-name.ts';
import { cleanSessionTitle, createSessionTitleWatch, userTitleToSend } from './session-title.ts';

describe('cleaning a title an agent session reports', () => {
  it('flattens whitespace, newlines and control characters', () => {
    expect(cleanSessionTitle('  Fix\n\n the\u0007 date\t divider  ', [])).toBe(
      'Fix the date divider',
    );
    expect(cleanSessionTitle('‮Fix​ it', [])).toBe('Fix it');
  });

  it('caps the length at the rename limit', () => {
    const title = cleanSessionTitle('word '.repeat(80), [])!;
    expect(title.length).toBeLessThanOrEqual(100);
    expect(title.endsWith('…')).toBe(true);
    expect(cleanSessionTitle('x'.repeat(100), [])).toBe('x'.repeat(100));
  });

  it('redacts secret values from the project and known secret shapes', () => {
    const value = 'correct-horse-battery-staple';
    expect(cleanSessionTitle(`Use ${value} for login`, [value])).not.toContain(value);
    const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
    expect(cleanSessionTitle(`Rotate ${token}`, [])).not.toContain(token);
  });

  it('gives nothing for an empty title', () => {
    expect(cleanSessionTitle(' \n\u0007\t', [])).toBeNull();
  });
});

describe('watching a turn for the session title', () => {
  const title = (value: string) => ({ kind: 'session_title', title: value }) as const;

  it('keeps the last usable title', async () => {
    const watch = createSessionTitleWatch([], {});
    await watch.see(title('First'));
    await watch.see(title(' \n '));
    await watch.see(title('Second'));
    await watch.see({ kind: 'plan', entries: [] });
    expect(watch.latest()).toBe('Second');
  });

  it('ignores the name Spark gave the session', async () => {
    const named = createSessionTitleWatch([], { sessionTitle: 'Fix the  date divider' });
    await named.see(title('Fix the date divider'));
    expect(named.latest()).toBeNull();
    const unnamed = createSessionTitleWatch([], {});
    await unnamed.see(title(DEFAULT_SESSION_NAME));
    expect(unnamed.latest()).toBeNull();
  });

  it('reports each new title once, cleaned, as it arrives', async () => {
    const shown: string[] = [];
    const value = 'correct-horse-battery-staple';
    const watch = createSessionTitleWatch([value], {}, async (reported) => {
      shown.push(reported);
      return 'show';
    });
    await watch.see(title('  Fix the\n date divider '));
    await watch.see(title('Fix the date divider'));
    await watch.see(title(''));
    await watch.see(title(DEFAULT_SESSION_NAME));
    await watch.see(title(`Use ${value} ${'for the login page '.repeat(10)}`));
    expect(shown[0]).toBe('Fix the date divider');
    expect(shown).toHaveLength(2);
    expect(shown[1]).not.toContain(value);
    expect(shown[1]!.length).toBeLessThanOrEqual(100);
  });

  it('forgets a title the chat knows as a name Spark sent', async () => {
    const watch = createSessionTitleWatch([], {}, async (reported) =>
      reported === 'Old name' ? 'echo' : 'keep',
    );
    await watch.see(title('Agent name'));
    await watch.see(title('Old name'));
    expect(watch.latest()).toBe('Agent name');
  });

  it('keeps the title for the end of the turn when it could not be shown', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const watch = createSessionTitleWatch([], {}, async () => {
      throw new Error('database gone');
    });
    await expect(watch.see(title('Agent name'))).resolves.toBeUndefined();
    expect(watch.latest()).toBe('Agent name');
    errors.mockRestore();
  });

  it('tries a title again after it could not be shown, and not after it was', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const attempts: string[] = [];
    const watch = createSessionTitleWatch([], {}, async (reported) => {
      attempts.push(reported);
      if (attempts.length === 1) throw new Error('database gone');
      return 'show';
    });
    await watch.see(title('Agent name'));
    await watch.see(title('Agent name'));
    await watch.see(title('Agent name'));
    expect(attempts).toEqual(['Agent name', 'Agent name']);
    errors.mockRestore();
  });
});

describe('the title Spark sends to an agent session', () => {
  it('is only a title the user chose', () => {
    expect(userTitleToSend({ userTitle: 'My name' })).toEqual({ sessionTitle: 'My name' });
    expect(userTitleToSend({ userTitle: null })).toEqual({});
    expect(userTitleToSend({ userTitle: '' })).toEqual({});
    expect(userTitleToSend({})).toEqual({});
  });
});
