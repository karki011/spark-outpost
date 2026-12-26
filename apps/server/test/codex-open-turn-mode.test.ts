import { afterEach, describe, expect, it, vi } from 'vitest';
import { startCodexAdapter, type CodexAdapter } from './codex-adapter.fixture.ts';

const text = (value: string) => [{ type: 'text', text: value }];

describe.skipIf(process.platform === 'win32')(
  'a mode change while a Codex turn is open',
  { timeout: 15_000 },
  () => {
    let codex: CodexAdapter;

    afterEach(() => codex.stop());

    const setMode = (value: string) =>
      codex.request('session/set_config_option', {
        sessionId: codex.sessionId,
        configId: 'mode',
        value,
      });
    const modeOf = (options: unknown) =>
      (options as { id: string; currentValue: unknown }[]).find((option) => option.id === 'mode')
        ?.currentValue;
    const steer = (value: string) =>
      codex.request('_session/steering', {
        sessionId: codex.sessionId,
        prompt: text(value),
        _meta: { steering: { idleBehavior: 'promptRequired' } },
      });
    const turnsStarted = (count: number) =>
      vi.waitFor(async () => expect(await codex.calls('turn/start')).toHaveLength(count), 5_000);

    async function openTurn(mode: string, env: Record<string, string> = {}) {
      codex = await startCodexAdapter(env);
      await setMode(mode);
      const ended = codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: text('#wait for the sub-agent'),
      });
      ended.catch(() => undefined);
      await turnsStarted(1);
      return { ended };
    }

    it.each(['agent', 'agent-full-access', 'workspace-write'])(
      'goes on in a new turn that asks every time after %s, in the same prompt',
      async (before) => {
        const { ended } = await openTurn(before);
        await setMode('ask-every-action');
        expect(await ended).toMatchObject({ stopReason: 'end_turn' });
        const [first, second] = await codex.calls('turn/start');
        expect(await codex.calls('turn/interrupt')).toHaveLength(1);
        if (before === 'agent-full-access') {
          expect(first!.params).toMatchObject({
            approvalPolicy: 'untrusted',
            sandboxPolicy: { type: 'dangerFullAccess' },
          });
        } else expect(first!.params.approvalPolicy).not.toBe('untrusted');
        expect(second!.params).toMatchObject({
          approvalPolicy: 'untrusted',
          approvalsReviewer: 'user',
        });
        expect(JSON.stringify(second!.params.input)).toContain('did not cancel your work');
        expect((await codex.calls('thread/settings/update')).at(-1)!.params).toMatchObject({
          approvalPolicy: 'untrusted',
          approvalsReviewer: 'user',
        });
      },
    );

    const subagentEnds = () =>
      codex.updates.filter((update) => update.sessionUpdate === 'subagent_state_update');

    it('keeps a running sub-agent open when the turn goes on in the new mode', async () => {
      const { ended } = await openTurn('agent-full-access', { FAKE_CODEX_DELEGATES: '1' });
      await vi.waitFor(
        () => expect(codex.updates.map((it) => it.sessionUpdate)).toContain('subagent_spawned'),
        5_000,
      );
      await setMode('ask-every-action');
      await turnsStarted(2);
      await vi.waitFor(() => expect(JSON.stringify(codex.updates)).toContain('answered turn-2'));
      expect(subagentEnds()).toEqual([]);
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      await ended;
      expect(subagentEnds()).toMatchObject([{ state: 'cancelled' }]);
    });

    it('ends the sub-agents with a turn Codex would not let the change replace', async () => {
      codex = await startCodexAdapter({
        FAKE_CODEX_DELEGATES: '1',
        FAKE_CODEX_GOES_ON: '1',
        FAKE_CODEX_INTERRUPT_FAIL: '1',
      });
      await setMode('agent-full-access');
      const ended = codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: text('hello'),
      });
      ended.catch(() => undefined);
      await vi.waitFor(() => expect(JSON.stringify(codex.updates)).toContain('answered turn-1'));
      await new Promise((resolve) => setTimeout(resolve, 100));
      await setMode('ask-every-action').catch(() => undefined);
      expect(await codex.calls('turn/interrupt')).toHaveLength(1);
      await vi.waitFor(() => expect(subagentEnds()).toMatchObject([{ state: 'failed' }]), 5_000);
    });

    it('gives a message sent right after the change to the new turn only', async () => {
      const { ended } = await openTurn('agent-full-access');
      const changed = setMode('ask-every-action');
      const outcome = await steer('run the command');
      await changed;
      await ended;
      const steers = await codex.calls('turn/steer');
      expect(steers.map((call) => call.params.expectedTurnId)).not.toContain('turn-1');
      expect(['injected', 'promptRequired']).toContain(outcome.outcome);
    });

    it('carries a message Codex had not read yet into the new turn, once', async () => {
      const { ended } = await openTurn('agent-full-access');
      const steered = steer('#unread message');
      await vi.waitFor(async () => expect(await codex.calls('turn/steer')).toHaveLength(1), 5_000);
      await setMode('ask-every-action');
      await ended;
      expect(await steered).toMatchObject({ outcome: 'injected' });
      const [, second] = await codex.calls('turn/start');
      expect(JSON.stringify(second!.params.input).split('#unread message')).toHaveLength(2);
    });

    it.each([
      ['ask-every-action', 'agent-full-access'],
      ['workspace-write', 'agent'],
    ])('keeps the turn when %s becomes the looser %s', async (before, after) => {
      const { ended } = await openTurn(before);
      await setMode(after);
      expect(await codex.calls('turn/interrupt')).toHaveLength(0);
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      expect(await ended).toMatchObject({ stopReason: 'cancelled' });
      expect(await codex.calls('turn/start')).toHaveLength(1);
    });

    it('starts one turn for a prompt when no mode was chosen', async () => {
      codex = await startCodexAdapter();
      const prompt = text('hello');
      await codex.request('session/prompt', { sessionId: codex.sessionId, prompt });
      expect(await codex.calls('turn/start')).toHaveLength(1);
      expect(await codex.calls('turn/interrupt')).toHaveLength(0);
    });

    it('stays stopped when the user stops during the change', async () => {
      const { ended } = await openTurn('agent-full-access');
      const changed = setMode('ask-every-action');
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      expect(await ended).toMatchObject({ stopReason: 'cancelled' });
      await changed.catch(() => undefined);
      expect(await codex.calls('turn/start')).toHaveLength(1);
    });

    const lastUpdateMode = () =>
      codex.updates
        .filter((update) => update.sessionUpdate === 'config_option_update')
        .map((update) => modeOf(update.configOptions))
        .at(-1);
    const nextTurn = async () => {
      await codex.request('session/prompt', { sessionId: codex.sessionId, prompt: text('hello') });
      return (await codex.calls('turn/start')).at(-1)!.params;
    };

    it('makes a stricter change Codex refuses to save, ends the open turn and reports the new mode', async () => {
      const { ended } = await openTurn('agent-full-access', { FAKE_CODEX_SETTINGS_FAIL: '1' });
      expect(modeOf((await setMode('ask-every-action')).configOptions)).toBe('ask-every-action');
      expect(await ended).toMatchObject({ stopReason: 'end_turn' });
      expect((await codex.calls('turn/start'))[1]!.params.approvalPolicy).toBe('untrusted');
      expect(lastUpdateMode()).toBe('ask-every-action');
      expect(await nextTurn()).toMatchObject({
        approvalPolicy: 'untrusted',
        sandboxPolicy: { type: 'workspaceWrite' },
      });
    });

    it('keeps the earlier mode when Codex refuses a looser one during a turn', async () => {
      const { ended } = await openTurn('read-only', { FAKE_CODEX_SETTINGS_FAIL: '1' });
      await expect(setMode('agent-full-access')).rejects.toThrow();
      expect(await codex.calls('turn/interrupt')).toHaveLength(0);
      expect(lastUpdateMode()).not.toBe('agent-full-access');
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      await ended;
      expect(await nextTurn()).toMatchObject({
        approvalPolicy: 'on-request',
        sandboxPolicy: { type: 'readOnly' },
      });
      expect(modeOf((await setMode('read-only')).configOptions)).toBe('read-only');
    });

    const saves = (count: number) =>
      vi.waitFor(async () =>
        expect(await codex.calls('thread/settings/update')).toHaveLength(count),
      );
    async function turnDuringSave(started: number) {
      const turn = nextTurn();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(await codex.calls('turn/start')).toHaveLength(started);
      return turn;
    }

    it('holds a turn until Codex answers a looser change, and starts it in the earlier mode after a refusal', async () => {
      codex = await startCodexAdapter({
        FAKE_CODEX_SETTINGS_FAIL: 'dangerFullAccess',
        FAKE_CODEX_SETTINGS_DELAY_MS: '500',
      });
      await setMode('read-only');
      const change = setMode('agent-full-access');
      change.catch(() => undefined);
      await saves(2);
      expect(await turnDuringSave(0)).toMatchObject({
        approvalPolicy: 'on-request',
        sandboxPolicy: { type: 'readOnly' },
      });
      await expect(change).rejects.toThrow();
      expect((await nextTurn()).sandboxPolicy).toMatchObject({ type: 'readOnly' });
    });

    it('does not widen the sandbox for a refused change between modes that both ask', async () => {
      codex = await startCodexAdapter({
        FAKE_CODEX_SETTINGS_FAIL: 'untrusted',
        FAKE_CODEX_SETTINGS_DELAY_MS: '500',
      });
      await setMode('read-only');
      const change = setMode('ask-every-action');
      change.catch(() => undefined);
      await saves(2);
      expect((await turnDuringSave(0)).sandboxPolicy).toMatchObject({ type: 'readOnly' });
      await expect(change).rejects.toThrow();
    });

    it('starts the held turn in a looser mode once Codex has saved it', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_DELAY_MS: '500' });
      await setMode('read-only');
      const change = setMode('workspace-write');
      await saves(2);
      expect((await turnDuringSave(0)).sandboxPolicy).toMatchObject({ type: 'workspaceWrite' });
      await change;
    });

    it('starts the held turn in a stricter mode once Codex has saved it', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_DELAY_MS: '500' });
      await setMode('agent-full-access');
      const change = setMode('read-only');
      await saves(2);
      expect((await turnDuringSave(0)).sandboxPolicy).toMatchObject({ type: 'readOnly' });
      await change;
    });

    it('holds the first turn of a session whose mode Codex still has to save', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_DELAY_MS: '500' });
      const change = setMode('read-only');
      await saves(1);
      expect(await turnDuringSave(0)).toMatchObject({
        approvalPolicy: 'on-request',
        sandboxPolicy: { type: 'readOnly' },
      });
      await change;
    });

    it('starts the held turn in the last of two changes', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_DELAY_MS: '400' });
      await setMode('read-only');
      const changes = [setMode('workspace-write'), setMode('agent')];
      await saves(2);
      const started = await turnDuringSave(0);
      expect(started).toMatchObject({
        approvalsReviewer: 'auto_review',
        sandboxPolicy: { type: 'workspaceWrite' },
      });
      expect(await codex.calls('thread/settings/update')).toHaveLength(3);
      await Promise.all(changes);
    });

    it.each([
      ['a change between modes that both ask', 'read-only', 'ask-every-action', 'untrusted'],
      ['a stricter change', null, 'read-only', 'readOnly'],
    ])(
      'keeps a held turn out of %s that Codex refuses after the first one',
      async (_name, before, refused, refusing) => {
        codex = await startCodexAdapter({
          FAKE_CODEX_SETTINGS_FAIL: refusing,
          FAKE_CODEX_SETTINGS_DELAY_MS: '400',
        });
        if (before) await setMode(before);
        const earlier = (await codex.calls('thread/settings/update')).length;
        const first = setMode('workspace-write');
        await saves(earlier + 1);
        const held = nextTurn();
        await new Promise((resolve) => setTimeout(resolve, 100));
        const second = setMode(refused);
        second.catch(() => undefined);
        await saves(earlier + 2);
        expect(await codex.calls('turn/start')).toHaveLength(0);
        expect(await held).toMatchObject({
          approvalPolicy: 'on-request',
          sandboxPolicy: { type: 'workspaceWrite' },
        });
        await first;
        await expect(second).rejects.toThrow();
        expect(await codex.calls('turn/start')).toHaveLength(1);
        expect(await codex.calls('turn/interrupt')).toHaveLength(0);
        expect(modeOf((await setMode('workspace-write')).configOptions)).toBe('workspace-write');
      },
    );

    it('ends a prompt held behind two changes as cancelled on Stop', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_DELAY_MS: '800' });
      await setMode('read-only');
      const changes = [setMode('workspace-write'), setMode('agent')];
      await saves(2);
      const ended = codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: text('hello'),
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      expect(await ended).toMatchObject({ stopReason: 'cancelled' });
      await Promise.all(changes);
      expect(await codex.calls('turn/start')).toHaveLength(0);
      expect(await codex.calls('turn/interrupt')).toHaveLength(0);
      expect((await nextTurn()).approvalsReviewer).toBe('auto_review');
    });

    it('ends a held prompt as cancelled on Stop, without starting a turn', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_DELAY_MS: '1500' });
      await setMode('read-only');
      const change = setMode('agent-full-access');
      await saves(2);
      const ended = codex.request('session/prompt', {
        sessionId: codex.sessionId,
        prompt: text('hello'),
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
      codex.notify('session/cancel', { sessionId: codex.sessionId });
      expect(await ended).toMatchObject({ stopReason: 'cancelled' });
      await change;
      expect(await codex.calls('turn/start')).toHaveLength(0);
      expect((await nextTurn()).sandboxPolicy).toMatchObject({ type: 'dangerFullAccess' });
    });

    it('keeps the earlier mode when Codex refuses a change with no turn open', async () => {
      codex = await startCodexAdapter({ FAKE_CODEX_SETTINGS_FAIL: 'always' });
      const before = (await nextTurn()).sandboxPolicy;
      await expect(setMode('agent-full-access')).rejects.toThrow();
      await expect(setMode('read-only')).rejects.toThrow();
      expect((await nextTurn()).sandboxPolicy).toEqual(before);
    });
  },
);
