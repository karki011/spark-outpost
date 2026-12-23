import { afterEach, expect, it, vi } from 'vitest';
import { processListRead, processListUnread } from './process-list.ts';

afterEach(() => {
  processListRead();
  vi.restoreAllMocks();
});

it('says once that the process list could not be read, and again after it was read', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const overflow = Object.assign(new Error('/bin/ps with private arguments'), { code: 'ENOBUFS' });
  processListUnread(overflow);
  processListUnread(overflow);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]![0]).toContain('ENOBUFS');
  expect(warn.mock.calls[0]![0]).not.toContain('private');

  processListRead();
  processListUnread(overflow);
  expect(warn).toHaveBeenCalledTimes(2);
});
