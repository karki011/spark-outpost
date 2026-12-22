import { describe, expect, it } from 'vitest';
import type { TurnHandlers } from './live-binding.ts';
import { createOpenAsks } from './open-asks.ts';

describe('open asks', () => {
  it.each(['permission', 'question'] as const)('counts a %s until it is answered', async (kind) => {
    let answer: (value: unknown) => void = () => undefined;
    const pending = new Promise((resolve) => {
      answer = resolve;
    });
    const asks = createOpenAsks();
    const handlers = asks.watch({
      permission: () => pending,
      question: () => pending,
    } as unknown as TurnHandlers);
    expect(asks.any()).toBe(false);

    const asked = handlers[kind]({} as never, 1, new AbortController().signal);
    expect(asks.any()).toBe(true);

    answer({});
    await asked;
    expect(asks.any()).toBe(false);
  });

  it('no longer counts one that failed', async () => {
    const asks = createOpenAsks();
    const handlers = asks.watch({
      permission: () => Promise.reject(new Error('gone')),
    } as unknown as TurnHandlers);

    await expect(handlers.permission({} as never, 1, new AbortController().signal)).rejects.toThrow(
      'gone',
    );
    expect(asks.any()).toBe(false);
  });
});
