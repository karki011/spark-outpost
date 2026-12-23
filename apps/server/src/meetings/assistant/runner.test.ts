import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { FAKE_ACP_LAUNCH as launch } from '../../../test/fake-acp-support.ts';
import type { Db } from '../../persistence/db.ts';
import { childEnvironment } from '../../setup/environment.ts';
import { createRunner, meetingBlocks, SESSION_PROMPT_CHARS } from './runner.ts';

vi.mock('../model-settings.ts', () => ({
  meetingModelView: async () => ({
    questionsOn: { provider: 'codex', model: null, modelLabel: null, effort: null },
  }),
}));
vi.mock('../../persistence/acp-v2-settings.ts', () => ({
  acpV2Enabled: async () => false,
  effectiveAcpV2: () => false,
}));

function scriptedRunner() {
  const folder = mkdtempSync(join(tmpdir(), 'meeting-runner-'));
  const log = join(folder, 'methods.log');
  const runner = createRunner({} as Db, 'workspace', {
    secrets: { get: async () => null },
    launch,
    env: {
      ...childEnvironment(process.env),
      FAKE_ACP_METHOD_LOG: log,
      FAKE_ACP_SESSION_STORE: join(folder, 'sessions'),
      FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ delete: {} }),
    },
  });
  const deleted = () =>
    existsSync(log) ? readFileSync(log, 'utf8').split('session/delete').length - 1 : 0;
  const answer = (prompt: string) =>
    runner.answer(
      { prompt: `#recall ${prompt}`, question: 'What changed?', files: [], fileIds: [] },
      () => undefined,
    );
  return { runner, deleted, answer };
}

it('deletes the provider session when the meeting ends', { timeout: 20_000 }, async () => {
  const { runner, deleted, answer } = scriptedRunner();
  expect(await answer('Private notes')).toContain('Private notes');
  expect(deleted()).toBe(0);
  runner.close();
  await runner.closed();
  expect(deleted()).toBe(1);
});

it('starts a new session once the last one holds too much', { timeout: 20_000 }, async () => {
  const { runner, deleted, answer } = scriptedRunner();
  await answer('First');
  await answer('Second');
  expect(deleted()).toBe(0);
  await answer('x'.repeat(SESSION_PROMPT_CHARS));
  runner.close();
  await runner.closed();
  expect(deleted()).toBe(2);
});

it('keeps text and supported images when a model cannot read a meeting PDF', () => {
  const input = {
    prompt: 'What changed?',
    files: [
      {
        kind: 'file' as const,
        mediaType: 'application/pdf',
        name: 'brief.pdf',
        data: Buffer.from('private'),
      },
      {
        kind: 'image' as const,
        mediaType: 'image/png',
        name: 'slide.png',
        data: Buffer.from('pixels'),
      },
    ],
  };
  const blocks = meetingBlocks(input, { image: true, embeddedContext: false });
  expect(blocks.map((block) => block.type)).toEqual(['text', 'text', 'image']);
  expect(blocks[0]).toMatchObject({ text: input.prompt });
  expect(blocks[1]).toMatchObject({ text: expect.stringContaining('brief.pdf') });
  expect(
    meetingBlocks(input, { image: false, embeddedContext: false }).every(
      (block) => block.type === 'text',
    ),
  ).toBe(true);
});
