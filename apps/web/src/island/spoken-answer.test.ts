import { expect, it, vi } from 'vitest';
import { createSpokenAnswer } from './spoken-answer.ts';

function fixture(silent = false) {
  let id = 0;
  const speak = vi.fn(async (_text: string) => (silent ? null : String(++id)));
  const hush = vi.fn(async () => {});
  const finish = vi.fn();
  const stream = createSpokenAnswer({ speak, hush }, finish);
  return { stream, speak, hush, finish };
}

it('speaks stable sentences before completion and follows only after the last acknowledgement', async () => {
  const { stream, speak, finish } = fixture();
  stream.update('The version is v1.');
  expect(speak).not.toHaveBeenCalled();
  stream.update('The version is v1.2. W');
  await Promise.resolve();
  expect(speak.mock.calls).toEqual([['The version is v1.2.']]);
  stream.update('The version is v1.2. Works! More');
  stream.update('The version is v1.2. Works! More', true);
  stream.spoken('stale', false);
  expect(speak).toHaveBeenCalledTimes(1);
  stream.spoken('1', false);
  await Promise.resolve();
  expect(speak.mock.calls[1]).toEqual(['Works! More']);
  stream.spoken('1', false);
  expect(finish).not.toHaveBeenCalled();
  stream.spoken('2', false);
  stream.spoken('2', false);
  stream.update('The version is v1.2. Works! More', true);
  expect(finish.mock.calls).toEqual([['played']]);
  expect(speak).toHaveBeenCalledTimes(2);
});

it('holds back code fences and link targets while they are incomplete', async () => {
  const { stream, speak } = fixture();
  stream.update('```\nNever read this. More');
  stream.update('```\nNever read this. More\n``` [Guide](https://abc. More');
  expect(speak).not.toHaveBeenCalled();
  stream.update('```\nNever read this. More\n``` [Guide](https://abc.com) is **here**. More');
  await Promise.resolve();
  expect(speak.mock.calls).toEqual([['Guide is here.']]);
});

it.each(['pending', 'between', 'interrupted', 'replaced'])(
  'drops stale chunks when %s',
  async (reason) => {
    const { stream, speak, hush, finish } = fixture();
    stream.update('First. Second');
    if (reason === 'pending') stream.cancel();
    await Promise.resolve();
    if (reason === 'between') {
      stream.spoken('1', false);
      stream.cancel();
    }
    if (reason === 'interrupted') stream.spoken('1', true);
    if (reason === 'replaced') stream.update('Redacted. Second', true);
    stream.update('First. Second', true);
    stream.spoken('1', false);
    expect(finish.mock.calls).toEqual([['interrupted']]);
    expect(hush).toHaveBeenCalledTimes(reason === 'pending' || reason === 'replaced' ? 1 : 0);
    expect(speak).toHaveBeenCalledTimes(1);
  },
);

it('waits for completion without retrying if speech is unavailable', async () => {
  const { stream, speak, finish } = fixture(true);
  stream.update('First. Second');
  await Promise.resolve();
  expect(finish).not.toHaveBeenCalled();
  stream.update('First. Second', true);
  expect(finish.mock.calls).toEqual([['silent']]);
  expect(speak).toHaveBeenCalledTimes(1);
});

it('keeps a single reply budget across all chunks', async () => {
  const { stream, speak } = fixture();
  stream.update('First. Second');
  await Promise.resolve();
  stream.spoken('1', false);
  stream.update('First. Second' + 'a'.repeat(6000), true);
  expect(speak.mock.calls.flat().join(' ')).toHaveLength(4000);
});

it.each(['**', '__', '*', '_', '~~', '`'])(
  'keeps streaming across unfinished %s formatting',
  async (marker) => {
    const { stream, speak, finish, hush } = fixture();
    const start = 'Ready. ' + marker + 'The first check passed. The second';
    stream.update(start);
    await Promise.resolve();
    expect(speak.mock.calls).toEqual([['Ready.']]);
    stream.spoken('1', false);
    stream.update(start + ' check passed.' + marker, true);
    await Promise.resolve();
    expect(speak.mock.calls[1]).toEqual(['The first check passed. The second check passed.']);
    stream.spoken('2', false);
    expect(finish.mock.calls).toEqual([['played']]);
    expect(hush).not.toHaveBeenCalled();
  },
);

it('waits for both closing stars before reading a two-sentence answer', async () => {
  const { stream, speak, finish } = fixture();
  stream.update('**The first check passed. The second');
  stream.update('**The first check passed. The second check passed.*');
  expect(speak).not.toHaveBeenCalled();
  stream.update('**The first check passed. The second check passed.**', true);
  await Promise.resolve();
  expect(speak.mock.calls).toEqual([['The first check passed. The second check passed.']]);
  stream.spoken('1', false);
  expect(finish.mock.calls).toEqual([['played']]);
});

it('streams identifiers without mistaking their underscores for emphasis', async () => {
  const { stream, speak } = fixture();
  stream.update('Check snake_case and file_name.ts. More');
  await Promise.resolve();
  expect(speak).toHaveBeenCalledWith('Check snake_case and file_name.ts.');
});

it('leaves pencil coordinates out of speech', async () => {
  const { stream, speak } = fixture();
  stream.update('Enlarge it. <!--ink:[[[0,0],[1,1]]]-->', true);
  await Promise.resolve();
  expect(speak.mock.calls).toEqual([['Enlarge it.']]);
});
