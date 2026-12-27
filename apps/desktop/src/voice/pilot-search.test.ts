import { expect, it, vi } from 'vitest';
import { createPilotSearch } from './pilot-search.ts';

const chrome = 'open Chrome, go to YouTube and search for R&B.';
const safari = chrome.replace('Chrome', 'Safari');
const ready = () => true;

function fixture() {
  const allowed = vi.fn(async () => true);
  const verify = vi.fn(async () => {});
  const open = vi.fn(async () => {});
  const search = createPilotSearch(allowed, verify, open);
  const wake = (text: string) => search.observe({ kind: 'wake', text, handsFree: true });
  return { allowed, verify, open, search, wake };
}

it('keeps a pending search through the confirmation shortcut, silence and yes', async () => {
  const { search, wake, open } = fixture();
  wake(chrome);
  search.observe({ kind: 'press' });
  for (const text of ['', 'yes'])
    search.observe({ kind: 'final', text, id: 'c', reason: 'silence' }, true);
  expect((await search.run(chrome, ready)).ok).toBe(true);
  expect(open).toHaveBeenCalledOnce();
});

it.each(['no', 'cancel', 'stop'])('discards a pending search on %s', async (text) => {
  const { search, wake, open } = fixture();
  wake(chrome);
  search.observe({ kind: 'final', text, id: 'c', reason: 'silence' }, true);
  expect((await search.run(chrome, ready)).ok).toBe(false);
  expect(open).not.toHaveBeenCalled();
});

it('binds one local decision to the exact query and browser, then encodes only the query', async () => {
  const { search, open, verify, wake } = fixture();
  wake(chrome);
  wake('yes');
  expect((await search.run(safari, ready)).ok).toBe(false);
  expect((await search.run(chrome.replace('R&B', 'rock'), ready)).ok).toBe(false);
  expect(open).not.toHaveBeenCalled();
  const attempt = search.run(chrome, ready);
  expect((await search.run(chrome, ready)).ok).toBe(false);
  expect((await attempt).ok).toBe(true);
  expect((await search.run(chrome, ready)).ok).toBe(false);
  expect(verify).toHaveBeenCalledExactlyOnceWith('Chrome');
  expect(open).toHaveBeenCalledExactlyOnceWith(
    '/Applications/Google Chrome.app',
    'https://www.youtube.com/results?search_query=R%26B',
  );
});

it('only opens the corrected target and invalidates work still awaiting profile checks', async () => {
  const { search, open, wake, allowed } = fixture();
  wake('Pilot mode, ' + chrome);
  allowed.mockImplementationOnce(async () => {
    wake('Actually, ' + safari);
    return true;
  });
  expect((await search.run(chrome, ready)).ok).toBe(false);
  expect((await search.run(safari, ready)).ok).toBe(true);
  expect(open).toHaveBeenCalledExactlyOnceWith(
    '/Applications/Safari.app',
    'https://www.youtube.com/results?search_query=R%26B',
  );
});

it('fails closed on unavailable control, failed signature verification or a late lock', async () => {
  const { search, open, wake, allowed, verify } = fixture();
  wake(chrome);
  allowed.mockResolvedValueOnce(false);
  expect((await search.run(chrome, ready)).ok).toBe(false);
  wake(chrome);
  verify.mockRejectedValueOnce(new Error('untrusted'));
  expect((await search.run(chrome, ready)).ok).toBe(false);
  wake(chrome);
  let locked = false;
  allowed.mockImplementationOnce(async () => {
    locked = true;
    return true;
  });
  expect((await search.run(chrome, () => !locked)).ok).toBe(false);
  expect(open).not.toHaveBeenCalled();
});

it('forgets dismissed, expired and stopped requests and ignores meetings', async () => {
  vi.useFakeTimers();
  try {
    const { search, open, wake } = fixture();
    wake(chrome);
    await search.run(null, ready);
    expect((await search.run(chrome, ready)).ok).toBe(false);
    wake(chrome);
    vi.advanceTimersByTime(90000);
    expect((await search.run(chrome, ready)).ok).toBe(false);
    wake(chrome);
    search.observe({ kind: 'wakeStop' });
    expect((await search.run(chrome, ready)).ok).toBe(false);
    search.observe({ kind: 'wake', text: chrome, meetingId: 'test', handsFree: false });
    expect((await search.run(chrome, ready)).ok).toBe(false);
    expect(open).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it.each([chrome, safari])(
  'uses only the last approved search for one spoken selection in %s',
  async (text) => {
    const select = vi.fn(async () => 'abcd1234_-Z');
    const open = vi.fn(async () => {});
    const pilot = createPilotSearch(
      async () => true,
      async () => {},
      open,
      select,
    );
    const wake = (text: string) => pilot.observe({ kind: 'wake', text, handsFree: true });
    const play = 'play the second one.';
    wake(play);
    expect((await pilot.run(play, ready)).ok).toBe(false);
    wake(text);
    await pilot.run(text, ready);
    wake(play);
    expect(select).not.toHaveBeenCalled();
    expect(pilot.context(play)).toEqual({
      browser: text === chrome ? 'Chrome' : 'Safari',
      query: 'R&B',
    });
    expect((await pilot.run('play the first one', ready)).ok).toBe(false);
    expect((await pilot.run(play, ready)).ok).toBe(true);
    expect(select).toHaveBeenCalledWith(
      { browser: text === chrome ? 'Chrome' : 'Safari', query: 'R&B' },
      2,
      expect.any(AbortSignal),
    );
    expect(open).toHaveBeenLastCalledWith(
      text === chrome ? '/Applications/Google Chrome.app' : '/Applications/Safari.app',
      'https://www.youtube.com/watch?v=abcd1234_-Z',
    );
    wake(play);
    expect((await pilot.run(play, ready)).ok).toBe(false);
  },
);

it('refuses stale context and invalid result IDs', async () => {
  vi.useFakeTimers();
  try {
    const select = vi.fn(async () => 'x&other=foo');
    const open = vi.fn(async () => {});
    const pilot = createPilotSearch(
      async () => true,
      async () => {},
      open,
      select,
    );
    const wake = (text: string) => pilot.observe({ kind: 'wake', text, handsFree: true });
    for (const expire of [true, false]) {
      wake(chrome);
      await pilot.run(chrome, ready);
      wake('play the second one');
      if (expire) vi.advanceTimersByTime(90001);
      expect((await pilot.run('play the second one', ready)).ok).toBe(false);
    }
    expect(open).toHaveBeenCalledTimes(2);
    expect(select).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
