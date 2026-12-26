import { expect, it, vi } from 'vitest';
import { pilotCloseTab } from '@spark-outpost/contracts';
import { createPilotSearch } from './pilot-search.ts';

const content = 'Close the current tab in Chrome.';
const ready = () => true;

function fixture() {
  const allowed = vi.fn(async () => true);
  const close = vi.fn(async () => true);
  const inspect = vi.fn(async () => ({ name: 'Chrome', close }));
  const pilot = createPilotSearch(allowed, undefined, undefined, undefined, inspect);
  const wake = (text: string) => pilot.observe({ kind: 'wake', text, handsFree: true });
  return { allowed, close, pilot, wake, inspect };
}

it('accepts named and current browsers and repairs the observed Brave mishearing only', () => {
  expect(pilotCloseTab('close this tab')).toBe('browser');
  expect(pilotCloseTab('close tab in Microsoft Edge')).toBe('Microsoft Edge');
  expect(pilotCloseTab('close the Brave tab')).toBe('Brave');
  expect(pilotCloseTab('close the current tab in Dia.')).toBe('Dia');
  expect(pilotCloseTab('close the current tab and brave.')).toBe('Brave');
  for (const text of [
    'close all tabs',
    'close all Chrome tabs',
    'close this tab and brave and quit',
    'close tab and send',
    'quit Safari',
    'close Chrome tab and quit',
    'close the other tab',
  ])
    expect(pilotCloseTab(text)).toBeNull();
});

it('consumes a voice command once and requires verification', async () => {
  for (const verified of [true, false]) {
    const { pilot, close, wake } = fixture();
    close.mockResolvedValue(verified);
    expect((await pilot.run(content, ready)).ok).toBe(false);
    wake(content);
    expect(pilot.context(content)).toBeNull();
    const result = pilot.run(content, ready);
    expect((await pilot.run(content, ready)).ok).toBe(false);
    expect((await result).ok).toBe(verified);
    expect(close).toHaveBeenCalledOnce();
  }
});

it.each([
  'cancel',
  'timeout',
  'meeting',
  'changed',
  'disabled',
  'locked',
  'wrong browser',
  'revoked',
])('does not close after %s', async (reason) => {
  vi.useFakeTimers();
  try {
    const { pilot, close, wake, allowed } = fixture();
    wake(content);
    if (reason === 'meeting')
      pilot.observe({ kind: 'wake', text: content, handsFree: true, meetingId: 'meeting' });
    if (reason === 'cancel') wake('cancel');
    if (reason === 'timeout') vi.advanceTimersByTime(5001);
    if (reason === 'changed') wake('close the Safari tab');
    if (reason === 'disabled') allowed.mockResolvedValue(false);
    if (reason === 'revoked') allowed.mockResolvedValueOnce(true).mockResolvedValue(false);
    expect(
      (
        await pilot.run(
          reason === 'wrong browser' ? 'close the Safari tab' : content,
          () => reason !== 'locked',
        )
      ).ok,
    ).toBe(false);
    expect(close).not.toHaveBeenCalled();
    pilot.clear();
  } finally {
    vi.useRealTimers();
  }
});

it('accepts an explicit push-to-talk Pilot close and keeps ordinary dictation inert', async () => {
  const { pilot, close } = fixture();
  const final = (text: string) =>
    pilot.observe({ kind: 'final', text, id: 'a', reason: 'stopped' });
  final(content);
  expect((await pilot.run(content, ready)).ok).toBe(false);
  final('Pilot mode, ' + content);
  expect((await pilot.run(content, ready)).ok).toBe(true);
  expect(close).toHaveBeenCalledOnce();
});

it('expires unclaimed commands only, not the verification of a claimed close', async () => {
  vi.useFakeTimers();
  try {
    const { pilot, wake, allowed } = fixture();
    wake(content);
    vi.advanceTimersByTime(4900);
    allowed.mockImplementationOnce(async () => {
      vi.advanceTimersByTime(2000);
      return true;
    });
    expect((await pilot.run(content, ready)).ok).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
