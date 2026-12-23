import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startCodexAdapter, type CodexAdapter } from './codex-adapter.fixture.ts';

describe.skipIf(process.platform === 'win32')(
  'a question Codex asks before it ends its turn',
  { timeout: 15_000 },
  () => {
    let codex: CodexAdapter;

    afterEach(() => codex.stop());

    async function ask(prompt: string) {
      codex = await startCodexAdapter();
      const turn = { stopReason: null as unknown };
      const ended = codex
        .request('session/prompt', {
          sessionId: codex.sessionId,
          prompt: [{ type: 'text', text: prompt }],
        })
        .then((response) => (turn.stopReason = response.stopReason));
      await vi.waitFor(() => expect(codex.asked).toHaveLength(1), 5_000);
      return { turn, ended };
    }

    const accept = { action: 'accept', content: { question_0: 'Redis' } };
    const inputs = async (method: string) =>
      (await codex.calls(method)).map((call) => JSON.stringify(call.params.input));

    it('keeps the prompt open and sends the answer as the next turn', async () => {
      const { turn, ended } = await ask('#ask');
      await delay(300);
      expect(turn.stopReason).toBeNull();
      codex.asked[0]!.answer(accept);
      expect(await ended).toBe('end_turn');
      const [, answer, ...more] = await inputs('turn/start');
      expect(answer).toContain('Redis');
      expect(more).toEqual([]);
      const said = codex.updates.filter((update) => update.sessionUpdate === 'agent_message_chunk');
      expect(JSON.stringify(said)).toContain('answered turn-2');
    });

    it('delivers an answer given just as the turn ends', async () => {
      const { ended } = await ask('#ask');
      codex.asked[0]!.answer(accept);
      expect(await ended).toBe('end_turn');
      const sent = [...(await inputs('turn/steer')), ...(await inputs('turn/start')).slice(1)];
      expect(sent.some((input) => input.includes('Redis'))).toBe(true);
    });

    it('puts the answer in the turn while Codex still works', async () => {
      const { ended } = await ask('#ask and work');
      codex.asked[0]!.answer(accept);
      await vi.waitFor(async () => expect(await inputs('turn/steer')).toHaveLength(1), 5_000);
      expect((await inputs('turn/steer'))[0]).toContain('Redis');
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      expect(await ended).toBe('cancelled');
    });

    it('takes a message while the question stays open', async () => {
      const { turn, ended } = await ask('#ask');
      await delay(200);
      const steered = await codex.request('_session/steering', {
        sessionId: codex.sessionId,
        prompt: [{ type: 'text', text: 'one more thing' }],
        _meta: { steering: { idleBehavior: 'promptRequired' } },
      });
      expect(steered.outcome).toBe('injected');
      await delay(200);
      expect(turn.stopReason).toBeNull();
      codex.asked[0]!.answer(accept);
      await ended;
      expect(await inputs('turn/start')).toHaveLength(3);
    });

    it('tells Codex when the question is skipped, then ends the prompt', async () => {
      const { ended } = await ask('#ask');
      await delay(200);
      codex.asked[0]!.answer({ action: 'decline' });
      expect(await ended).toBe('end_turn');
      const [, skipped, ...more] = await inputs('turn/start');
      expect(skipped).toContain('declined to answer');
      expect(more).toEqual([]);
    });

    it('ends the prompt when the user stops', async () => {
      const { ended } = await ask('#ask');
      await delay(200);
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      codex.asked[0]!.answer({ action: 'cancel' });
      await ended;
      expect(await inputs('turn/start')).toHaveLength(1);
    });
  },
);
