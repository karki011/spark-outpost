import { describe, expect, it, vi } from 'vitest';
import type { ChatSettings } from '@spark-outpost/contracts';
import { createDraftDefaults } from './draft-defaults.ts';

const settings = (model: string | null) => ({ provider: 'claude', model }) as ChatSettings;

const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

function slowServer() {
  const waiting: ((value: ChatSettings) => void)[] = [];
  const load = vi.fn(() => new Promise<ChatSettings>((resolve) => waiting.push(resolve)));
  return { load, answer: (value: ChatSettings) => waiting.shift()?.(value) };
}

describe('defaults for a new chat', () => {
  it('waits for the server only the first time', async () => {
    const server = slowServer();
    const defaults = createDraftDefaults(server.load);
    const first = defaults.get();
    server.answer(settings(null));
    expect(await first).toEqual(settings(null));

    expect(await defaults.get()).toEqual(settings(null));
    expect(server.load).toHaveBeenCalledTimes(2);
  });

  it('asks once for callers that arrive together', async () => {
    const server = slowServer();
    const defaults = createDraftDefaults(server.load);
    const both = Promise.all([defaults.get(), defaults.get()]);
    server.answer(settings(null));
    await both;
    expect(server.load).toHaveBeenCalledTimes(1);
  });

  it('tells listeners when the refreshed defaults differ, and serves them next', async () => {
    const server = slowServer();
    const defaults = createDraftDefaults(server.load);
    const changed = vi.fn();
    defaults.onChange(changed);
    const first = defaults.get();
    server.answer(settings(null));
    await first;

    await defaults.get();
    server.answer(settings(null));
    await settled();
    expect(changed).not.toHaveBeenCalled();

    await defaults.get();
    server.answer(settings('opus'));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(await defaults.get()).toEqual(settings('opus'));
  });

  it('keeps serving the kept defaults when a refresh fails', async () => {
    const load = vi
      .fn<() => Promise<ChatSettings>>()
      .mockResolvedValueOnce(settings(null))
      .mockRejectedValue(new Error('offline'));
    const defaults = createDraftDefaults(load);
    await defaults.get();
    expect(await defaults.get()).toEqual(settings(null));
    expect(await defaults.get()).toEqual(settings(null));
  });
});
