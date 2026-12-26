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
