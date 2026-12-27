import { describe, it, expect, vi } from 'vitest';
import { createScreen } from './screen.ts';

const options = { macPath: '/test', origin: 'http://localhost', apiToken: 'test' };
const id = 'first';
const front = { id, op: 'front', question: 'Click Back.' };
const app = {
  ok: true,
  name: 'Example',
  pid: 12,
  bundleId: 'app.example',
  signature: { valid: true, apple: false, teamId: null },
  token: 'window',
};
function setup() {
  const allowed = vi.fn(async () => true);
  const native = vi.fn(async (_path: string, request: object) =>
    'op' in request && request.op === 'read'
      ? {
          ...app,
          token: 'button',
          text: 'Visible text',
          bounds: {},
          ...('visual' in request && request.visual === true ? { image: 'preview' } : {}),
        }
      : app,
  );
  const screen = createScreen(options, () => new Set(), native, allowed);
  return { allowed, native, screen, run: (request: unknown) => screen.run(request, false) };
}
describe('Island window grants', () => {
  it('checks Mac control each time and binds one confirmed press to the identified button', async () => {
    const { run, native, allowed, screen } = setup();
    expect(await run(front)).toEqual({ name: 'Example', window: '' });
    expect(await run({ id, op: 'press' })).toEqual({ error: 'changed' });
    expect(await run({ id, op: 'read' })).toEqual({ target: 'Back', text: 'Visible text' });
    allowed.mockResolvedValueOnce(false);
    expect(await run({ id, op: 'press' })).toEqual({ error: 'disabled' });
    expect(native).toHaveBeenCalledTimes(2);
    screen.clear();
  });
  it('requires a fresh visual check for a button proposed from a window capture', async () => {
    const { run, native, screen } = setup();
    await run(front);
    expect(await run({ id, op: 'visual' })).toMatchObject({ image: 'preview', target: 'Back' });
    await run({ id, op: 'press' });
    expect(native.mock.calls[2]?.[1]).toMatchObject({ op: 'press', visual: true, token: 'button' });
    screen.clear();
  });
  it('consumes approval before dispatch even when the helper fails', async () => {
    const { run, native, screen } = setup();
    await run(front);
    await run({ id, op: 'read' });
    native.mockRejectedValueOnce(new Error());
    await run({ id, op: 'press' });
    expect(native.mock.calls[2]?.[1]).toEqual({
      op: 'press',
      pid: 12,
      bundleId: 'app.example',
      token: 'button',
      target: 'Back',
      approved: true,
    });
    expect(await run({ id, op: 'press' })).toEqual({ error: 'changed' });
    expect(native).toHaveBeenCalledTimes(3);
    screen.clear();
  });
  it('discards cancelled, replaced and expired grants', async () => {
    vi.useFakeTimers();
    try {
      const { run, native } = setup();
      await run(front);
      await run({ ...front, id: 'second' });
      await run({ id, op: 'read' });
      await run({ id: 'second', op: 'cancel' });
      await run({ id: 'second', op: 'visual' });
      await run(front);
      vi.advanceTimersByTime(90001);
      await run({ id, op: 'read' });
      expect(native).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
  it('rejects a protected app before reading', async () => {
    const { run, native, screen } = setup();
    native.mockResolvedValueOnce({
      ...app,
      bundleId: 'com.apple.systempreferences',
      signature: { ...app.signature, apple: true },
    });
    expect(await run(front)).toHaveProperty('error');
    await run({ id, op: 'visual' });
    expect(native).toHaveBeenCalledTimes(1);
    screen.clear();
  });
});

describe('Island control guide', () => {
  const question = 'Where is the Back button?';
  it('binds a single press to the exact highlighted navigation control without a text read', async () => {
    const { run, native, screen } = setup();
    await run({ ...front, question });
    native.mockResolvedValueOnce({
      ...app,
      bounds: {},
      guideKey: 'placement',
      text: 'private',
    } as typeof app);
    expect(await run({ id, op: 'guide' })).toEqual({ pointed: true, target: 'Back' });
    expect(native.mock.calls[1]?.[1]).toMatchObject({
      op: 'guide',
      token: 'window',
      target: 'Back',
    });
    expect(await run({ id, op: 'press' })).toEqual({ pressed: true });
    expect(native.mock.calls[2]?.[1]).toMatchObject({
      op: 'guidePress',
      token: 'placement',
      approved: true,
    });
    expect(await run({ id, op: 'press' })).toEqual({ error: 'changed' });
    screen.clear();
  });
  it('never arms an ordinary guide or a stale target', async () => {
    const { run, native, screen } = setup();
    await run({ ...front, question });
    native.mockResolvedValueOnce({ ...app, bounds: {} } as typeof app);
    expect(await run({ id, op: 'guide' })).toEqual({ pointed: true });
    expect(await run({ id, op: 'press' })).toEqual({ error: 'changed' });
    native.mockResolvedValueOnce({
      ...app,
      bounds: {},
      token: 'another',
      guideKey: 'stale',
    } as typeof app);
    expect(await run({ id, op: 'guide' })).toHaveProperty('error');
    expect(await run({ id, op: 'press' })).toEqual({ error: 'changed' });
    screen.clear();
  });
});

it('binds activity to the current guide and rejects invalid drawing data', async () => {
  const allowed = vi.fn(async () => true);
  const events: (() => void)[] = [];
  const clicked = vi.fn();
  const native = vi.fn(
    async (_: string, input: object, _signal: AbortSignal, onClick?: () => void) => {
      if (onClick) events.push(onClick);
      return { ...app, bounds: { x: 1 }, guideKey: 'test' };
    },
  );
  const screen = createScreen(options, () => new Set(), native, allowed);
  await screen.run({ ...front, question: 'Where is the Back button?' }, false);
  const action = { id, op: 'guide', style: 'pencil', caption: '1. Go back' };
  for (const strokes of [
    [[[2, 0]]],
    [[[0, -1]]],
    [[[0, NaN]]],
    [[[0]]],
    [Array(65).fill([0, 1])],
    Array(9).fill([[1, 0]]),
  ]) {
    expect(await screen.run({ ...action, strokes }, false)).toHaveProperty('error');
  }
  expect(native).toHaveBeenCalledOnce();
  const strokes = [
    [
      [0, 0],
      [1, 1],
    ],
  ];
  await screen.run({ ...action, strokes }, false, clicked);
  expect(native.mock.calls.at(-1)?.[1]).toMatchObject({ target: 'Back', strokes });
  await screen.run({ ...action, style: 'arrow' }, false, clicked);
  events[0]!();
  expect(clicked).not.toHaveBeenCalled();
  events[1]!();
  expect(clicked).toHaveBeenCalledWith(id);
  expect(await screen.run({ id, op: 'press' }, false)).toHaveProperty('error');
  screen.clear();
});

it('never restores a guide press after a click delivered alongside the ready reply', async () => {
  const native = vi.fn(
    async (_path: string, _request: object, _signal: AbortSignal, clicked?: () => void) => {
      clicked?.();
      return { ...app, bounds: { x: 1 }, guideKey: 'key' };
    },
  );
  const screen = createScreen(
    options,
    () => new Set(),
    native,
    async () => true,
  );
  await screen.run({ ...front, question: 'Where is the Back button?' }, false);
  const clicked = vi.fn();
  await screen.run({ id, op: 'guide', style: 'circle' }, false, clicked);
  expect(clicked).toHaveBeenCalledExactlyOnceWith(id);
  expect(await screen.run({ id, op: 'press' }, false)).toHaveProperty('error');
  expect(native).toHaveBeenCalledTimes(2);
  screen.clear();
});

it('renews the screen lifetime only after a verified redraw', async () => {
  vi.useFakeTimers();
  try {
    const screen = createScreen(
      options,
      () => new Set(),
      async () => ({ ...app, bounds: { x: 1 } }),
      async () => true,
    );
    await screen.run({ ...front, question: 'Where is the Back button?' }, false);
    const draw = () => screen.run({ id, op: 'guide', style: 'arrow' }, false);
    vi.advanceTimersByTime(80000);
    expect(await draw()).toEqual({ pointed: true });
    vi.advanceTimersByTime(11000);
    expect(await draw()).toEqual({ pointed: true });
    vi.advanceTimersByTime(90001);
    expect(await draw()).toHaveProperty('error');
  } finally {
    vi.useRealTimers();
  }
});
