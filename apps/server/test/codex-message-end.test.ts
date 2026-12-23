import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import { messageEnd } from '../src/agents/acp/message-phase.ts';
import { startCodexAdapter, type CodexAdapter } from './codex-adapter.fixture.ts';

describe.skipIf(process.platform === 'win32')(
  'the end of a Codex message',
  { timeout: 15_000 },
  () => {
    let codex: CodexAdapter;

    afterEach(() => codex.stop());

    it('is reported while the turn still runs', async () => {
      codex = await startCodexAdapter();
      const turn = codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: [{ type: 'text', text: '#say the answer' }],
      });
      let ended = false;
      void turn.then(() => (ended = true));
      const chunks = () =>
        codex.updates.filter((update) => update.sessionUpdate === 'agent_message_chunk') as Extract<
          acp.SessionUpdate,
          { sessionUpdate: 'agent_message_chunk' }
        >[];
      await vi.waitFor(() => expect(messageEnd(chunks().at(-1)?._meta)).toHaveLength(1), 5_000);
      expect(ended).toBe(false);
      const text = chunks().map(({ content }) => (content.type === 'text' ? content.text : ''));
      expect(text.join('')).toBe('answered turn-1');
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      await turn;
    });
  },
);
