import { afterEach, describe, expect, it } from 'vitest';
import {
  startCodexAdapter,
  type CodexAdapter,
  type CodexAdapterOptions,
} from './codex-adapter.fixture.ts';

const SPARK_MODES = [
  'read-only',
  'ask-every-action',
  'workspace-write',
  'agent',
  'agent-full-access',
];
const EXTERNAL = { CODEX_ACP_EXTERNAL_SANDBOX: 'true' };

describe.skipIf(process.platform === 'win32')(
  'what Codex is sent when Spark launches the adapter',
  { timeout: 30_000 },
  () => {
    let codex: CodexAdapter;

    afterEach(() => codex.stop());

    async function launched(env: Record<string, string> = {}, options: CodexAdapterOptions = {}) {
      codex = await startCodexAdapter(env, { sparkLaunch: true, ...options });
      return codex;
    }
    async function turnIn(mode: string) {
      await codex.request('session/set_config_option', {
        sessionId: codex.sessionId,
        configId: 'mode',
        value: mode,
      });
      await codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: [{ type: 'text', text: 'hello' }],
      });
      return {
        saved: (await codex.calls('thread/settings/update')).at(-1)!.params,
        started: (await codex.calls('turn/start')).at(-1)!.params,
      };
    }

    it('offers the external sandbox mode only outside Spark’s launch', async () => {
      codex = await startCodexAdapter(EXTERNAL);
      expect(codex.modes).toContain('external-sandbox');
      await codex.stop();
      await launched(EXTERNAL);
      expect(codex.modes).toEqual(SPARK_MODES);
      await expect(
        codex.request('session/set_config_option', {
          sessionId: codex.sessionId,
          configId: 'mode',
          value: 'external-sandbox',
        }),
      ).rejects.toThrow();
    });

    it('selects Spark’s named profile for every mode, with the session folder as the only root', async () => {
      await launched({ FAKE_CODEX_WRITABLE_ROOTS: '/opt/extra:~/elsewhere' });
      for (const mode of SPARK_MODES) {
        const { saved, started } = await turnIn(mode);
        expect(saved).toMatchObject({ permissions: mode });
        expect(saved).not.toHaveProperty('sandboxPolicy');
        expect(started).toMatchObject({
          permissions: mode,
          runtimeWorkspaceRoots: [codex.folder],
        });
        expect(started).not.toHaveProperty('sandboxPolicy');
      }
    });

    it.skipIf(process.platform !== 'darwin')(
      'names the profile from the linked folder and runs in the real one on macOS, where the adapter resolves a linked folder',
      async () => {
        await launched({}, { throughLink: true });
        const { saved, started } = await turnIn('workspace-write');
        expect(saved).toMatchObject({ permissions: 'workspace-write', cwd: codex.linkedFolder });
        expect(started).toMatchObject({
          permissions: 'workspace-write',
          cwd: codex.linkedFolder,
          environments: [{ cwd: codex.folder, runtimeWorkspaceRoots: [codex.folder] }],
        });
        expect(started).not.toHaveProperty('sandboxPolicy');
        expect(started).not.toHaveProperty('runtimeWorkspaceRoots');
      },
    );
  },
);
