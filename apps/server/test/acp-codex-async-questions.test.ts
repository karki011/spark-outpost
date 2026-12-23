import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import type { ProviderOutput, QuestionGate, QuestionReply } from '../src/providers/provider.ts';
import { replyText } from './fake-acp-support.ts';

const adapter = join(
  dirname(createRequire(import.meta.url).resolve('@agentclientprotocol/codex-acp/package.json')),
  'dist/index.js',
);
const appServer = join(import.meta.dirname, 'fake-codex-app-server.ts');

describe.skipIf(process.platform === 'win32')(
  'a question card of a Codex turn that ended',
  { timeout: 20_000 },
  () => {
    let dir: string;

    beforeEach(async () => {
      dir = await realpath(await mkdtemp(join(tmpdir(), 'spark-codex-card-')));
      const wrapper = (name: string, script: string) =>
        writeFile(join(dir, name), `#!/bin/sh\n${script} "$@"\n`).then(() =>
          chmod(join(dir, name), 0o755),
        );
      await writeFile(join(dir, 'log'), '');
      await wrapper('codex', `exec '${process.execPath}' '${appServer}'`);
      await wrapper(
        'adapter',
        `export CODEX_HOME='${dir}' CODEX_PATH='${dir}/codex' FAKE_CODEX_LOG='${dir}/log' FAKE_CODEX_ASKS=1\nexec '${process.execPath}' '${adapter}'`,
      );
    });

    afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

    async function run(ask: QuestionGate['ask'], controller = new AbortController()) {
      const codex = createAcpProvider({
        definition: agentDefinitions.codex,
        launch: { command: join(dir, 'adapter'), args: [] },
        cancelGraceMs: 2_000,
      });
      const outputs: ProviderOutput[] = [];
      let error: unknown = null;
      try {
        for await (const output of codex.run({
          prompt: 'go',
          history: [],
          settings: { method: 'cli', model: null, modelLabel: null, effort: null },
          projectRoots: [],
          signal: controller.signal,
          questions: { ask, open: async () => 'decline' },
        })) {
          outputs.push(output);
        }
      } catch (caught) {
        error = caught;
      }
      return { text: replyText(outputs), error };
    }

    it('stays open until it is answered, and the answer reaches Codex', async () => {
      let closed = false;
      const { text, error } = await run(async (_question, signal) => {
        await delay(1_500);
        closed = signal.aborted;
        return { action: 'accept', content: { question_0: 'Redis' } };
      });
      expect(error).toBeNull();
      expect(closed).toBe(false);
      expect(text).toContain('answered turn-2');
      expect(await readFile(join(dir, 'log'), 'utf8')).toContain('Redis');
    });

    it('closes when the user stops', async () => {
      const controller = new AbortController();
      let closed = false;
      await run(
        (_question, signal) =>
          new Promise<QuestionReply>((resolve) => {
            signal.addEventListener('abort', () => {
              closed = true;
              resolve({ action: 'cancel' });
            });
            setTimeout(() => controller.abort(), 300);
          }),
        controller,
      );
      expect(closed).toBe(true);
      const starts = (await readFile(join(dir, 'log'), 'utf8')).match(/"turn\/start"/g);
      expect(starts).toHaveLength(1);
    });
  },
);
