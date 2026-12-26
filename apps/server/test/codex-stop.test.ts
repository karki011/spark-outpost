import { afterEach, describe, expect, it, vi } from 'vitest';
import { startCodexAdapter, type CodexAdapter } from './codex-adapter.fixture.ts';

describe.skipIf(process.platform === 'win32')(
  'Stop during a Codex turn',
  { timeout: 15_000 },
  () => {
    let codex: CodexAdapter;

    afterEach(() => codex.stop());

    it('interrupts the turn of a sub-agent that is still running', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_DELEGATES: '1', FAKE_CODEX_GOES_ON: '1' });
      const ended = codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: [{ type: 'text', text: 'hello' }],
      });
      await vi.waitFor(() => expect(JSON.stringify(codex.updates)).toContain('answered turn-1'));
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      expect(await ended).toMatchObject({ stopReason: 'cancelled' });
      const interrupted = (await codex.calls('turn/interrupt')).map((call) => call.params);
      expect(interrupted).toContainEqual(expect.objectContaining({ turnId: 'helper-turn' }));
    });
  },
);
