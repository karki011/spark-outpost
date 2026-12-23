import { describe, expect, it } from 'vitest';
import { setup } from './voice-test-fixture.ts';

type Voice = Awaited<ReturnType<typeof setup>>['voice'];

async function holdScene(model = true) {
  const scene = await setup({ enabled: true, model });
  scene.view.target = true;
  await scene.voice.update({ shortcutMode: 'fn', hold: true });
  const hold = () => {
    scene.key('key_down');
    const press = scene.focused.at(-1);
    if (press?.kind !== 'press' || !press.holdId) throw new Error('missing hold');
    return press.holdId;
  };
  return { ...scene, hold };
}

describe('Fn hold', () => {
  it('ignores expired holds before reporting meeting or missing-model errors', async () => {
    const scene = await holdScene(false);
    const token = scene.hold();
    const listen = scene.voice.listen(1, 'dictation', '', undefined, token);
    scene.key('key_up');
    await expect(listen).resolves.toEqual({ ok: false, error: 'invalid' });
    scene.view.meeting = true;
    await expect(scene.voice.listen(1, 'dictation', '', undefined, token)).resolves.toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(scene.sent).toEqual([]);
    scene.voice.dispose();
  });

  it('reports an exit before the press reaches listen', async () => {
    const scene = await holdScene();
    const token = scene.hold();
    scene.helper.kill();
    await expect(scene.voice.listen(1, 'dictation', '', undefined, token)).resolves.toEqual({
      ok: false,
      error: 'failed',
    });
    scene.voice.dispose();
  });

  it('keeps the failure when the helper exits again before listen is called', async () => {
    const scene = await holdScene();
    const token = scene.hold();
    scene.helper.kill();
    await scene.voice.resumeKeys();
    scene.helper.kill();
    await expect(scene.voice.listen(1, 'dictation', '', undefined, token)).resolves.toEqual({
      ok: false,
      error: 'failed',
    });
    scene.voice.dispose();
  });

  it('sends an interrupted hold to the Island, which reports the failure', async () => {
    const scene = await holdScene();
    const token = scene.hold();
    scene.helper.kill();
    scene.voice.pressIsland(token);
    expect(scene.island).toEqual([{ kind: 'press', holdId: token }]);
    await expect(scene.voice.listen(1, 'dictation', '', undefined, token)).resolves.toEqual({
      ok: false,
      error: 'failed',
    });
    expect(scene.sent).toEqual([]);
    scene.voice.dispose();
  });

  it('reports a helper exit while the key is still down', async () => {
    const scene = await holdScene();
    const token = scene.hold();
    const listen = scene.voice.listen(1, 'dictation', '', undefined, token);
    scene.helper.kill();
    await expect(listen).resolves.toEqual({ ok: false, error: 'failed' });
    scene.voice.dispose();
  });

  it('rejects a release during model startup and skips a late Island fallback', async () => {
    const scene = await holdScene();
    const token = scene.hold();
    const listen = scene.voice.listen(1, 'dictation', '', undefined, token);
    scene.key('key_up');
    scene.voice.pressIsland(token);
    expect(scene.island).toEqual([]);
    await expect(listen).resolves.toEqual({ ok: false, error: 'invalid' });
    expect(scene.sent).toEqual([]);
    scene.voice.dispose();
  });

  it('stops only the listen started by this hold, ignoring old monitor events', async () => {
    const scene = await holdScene();
    const old = scene.registration();
    await scene.voice.resumeKeys();
    scene.key('key_down', old);
    expect(scene.focused).toEqual([]);
    const token = scene.hold();
    const result = await scene.voice.listen(1, 'dictation', '', undefined, token);
    if (!result.ok) throw new Error('not listening');
    scene.key('key_up', old);
    expect(scene.sent.some(({ event }) => event.kind === 'final')).toBe(false);
    scene.key('key_up');
    expect(scene.sent.at(-1)).toMatchObject({
      owner: 1,
      event: { kind: 'final', id: result.id, reason: 'stopped' },
    });
    const manual = await scene.voice.listen(1, 'dictation', '', undefined);
    expect(manual.ok).toBe(true);
    scene.key('key_up');
    expect(scene.sent.filter(({ event }) => event.kind === 'final')).toHaveLength(1);
    scene.voice.dispose();
  });

  it('invalidates a pending token on lock and stops an active hold on wake', async () => {
    const scene = await holdScene();
    const stale = scene.hold();
    scene.voice.silence();
    await expect(scene.voice.listen(1, 'dictation', '', undefined, stale)).resolves.toEqual({
      ok: false,
      error: 'invalid',
    });
    const token = scene.hold();
    await scene.voice.listen(1, 'dictation', '', undefined, token);
    await scene.voice.resumeKeys();
    expect(scene.sent.at(-1)).toMatchObject({ event: { kind: 'final', reason: 'stopped' } });
    scene.voice.dispose();
  });

  it('starts a hold made while the last one is still being transcribed', async () => {
    const scene = await holdScene();
    const first = scene.hold();
    const result = await scene.voice.listen(1, 'dictation', '', undefined, first);
    if (!result.ok) throw new Error('not listening');
    const send = scene.helper.send;
    const stops: string[] = [];
    scene.helper.send = (request, id) => {
      if (request.op !== 'stop') return send(request, id);
      stops.push(request.id);
      return request.id;
    };
    scene.key('key_up');
    scene.key('key_down');
    expect(stops).toEqual([result.id]);
    expect(scene.focused).toHaveLength(1);
    send({ op: 'stop', id: result.id });
    const next = scene.focused.at(-1);
    expect(scene.focused).toHaveLength(2);
    if (next?.kind !== 'press' || !next.holdId) throw new Error('missing hold');
    expect(next.holdId).not.toBe(first);
    const second = await scene.voice.listen(1, 'dictation', '', undefined, next.holdId);
    expect(second.ok).toBe(true);
    scene.voice.dispose();
  });

  it('forgets a waiting hold when the key goes up first', async () => {
    const scene = await holdScene();
    const result = await scene.voice.listen(1, 'dictation', '', undefined, scene.hold());
    if (!result.ok) throw new Error('not listening');
    const send = scene.helper.send;
    scene.helper.send = () => '';
    scene.key('key_up');
    scene.key('key_down');
    scene.key('key_up');
    send({ op: 'stop', id: result.id });
    expect(scene.focused).toHaveLength(1);
    scene.voice.dispose();
  });

  it('stops the microphone when the window that asked for it goes away', async () => {
    const scene = await holdScene();
    const result = await scene.voice.listen(1, 'dictation', '', undefined);
    if (!result.ok) throw new Error('not listening');
    scene.voice.dropOwner(2);
    expect(scene.sent.some(({ event }) => event.kind === 'cancelled')).toBe(false);
    scene.voice.dropOwner(1);
    expect(scene.sent.at(-1)).toEqual({ owner: 1, event: { kind: 'cancelled', id: result.id } });
    expect((await scene.voice.listen(2, 'dictation', '', undefined)).ok).toBe(true);
    scene.voice.dispose();
  });

  it.each([
    ['its window reloads', (voice: Voice) => voice.dropOwner(1)],
    ['the Mac locks', (voice: Voice) => voice.silence()],
  ])('leaves the microphone off when %s while the model loads', async (_name, leave) => {
    const scene = await holdScene();
    const listen = scene.voice.listen(1, 'dictation', '', undefined);
    leave(scene.voice);
    await expect(listen).resolves.toEqual({ ok: false, error: 'invalid' });
    expect(scene.sent).toEqual([]);
    expect((await scene.voice.listen(2, 'dictation', '', undefined)).ok).toBe(true);
    scene.voice.dispose();
  });

  it('starts a waiting hold when the window of the last one goes away', async () => {
    const scene = await holdScene();
    const result = await scene.voice.listen(1, 'dictation', '', undefined, scene.hold());
    if (!result.ok) throw new Error('not listening');
    scene.helper.send = () => '';
    scene.key('key_up');
    scene.key('key_down');
    expect(scene.focused).toHaveLength(1);
    scene.voice.dropOwner(1);
    expect(scene.focused).toHaveLength(2);
    scene.voice.dispose();
  });

  it('keeps command+Fn a toggle in hold mode', async () => {
    const scene = await holdScene();
    scene.key('fn_twice');
    expect(scene.focused).toEqual([{ kind: 'press' }]);
    scene.voice.dispose();
  });
});
