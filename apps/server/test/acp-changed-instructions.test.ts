import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SparkSessionPrefs } from '@spark-outpost/contracts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { CHANGED_INSTRUCTIONS_HEADING } from '../src/agents/acp/session-prompt.ts';
import type { PermissionGate } from '../src/providers/provider.ts';
import { chat, providerFor, send, store, type Chat } from './acp-live-chat-support.ts';
import { methodLog, waitFor } from './live-session-support.ts';

const MAIN = 'Folder: /work · Branch: main';
const FEATURE = 'Folder: /work · Branch: feature';

const told = (chatPrompt: string): SparkSessionPrefs => ({
  displayName: 'Sam',
  personality: 'facts',
  agentInstructions: '',
  chatPrompt,
});

const approvals: PermissionGate = {
  review: async () => ({ outcome: 'cancelled', note: 'Not asked' }),
};

const timesIn = (text: string, part: string) => text.split(part).length - 1;

function claudeChat(): { target: Chat; log: ReturnType<typeof methodLog> } {
  const log = methodLog(store);
  return { log, target: chat(providerFor(agentDefinitions.claude, log.file)) };
}

describe('changed chat instructions on a live session', { timeout: 30_000 }, () => {
  it.each(['claude', 'codex'] as const)(
    'tells %s once without restarting it, and again when they change back',
    async (agent) => {
      const log = methodLog(store);
      const target = chat(providerFor(agentDefinitions[agent], log.file));
      const first = await send(target, { spark: told(MAIN) });
      const second = await send(target, { spark: told(FEATURE) });
      const third = await send(target, { spark: told(FEATURE) });
      const back = await send(target, { spark: told(MAIN) });

      expect(first.text).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
      expect(timesIn(second.text, FEATURE)).toBe(1);
      expect(second.text).toContain(CHANGED_INSTRUCTIONS_HEADING);
      expect(second.text).not.toContain(MAIN);
      expect(third.text).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
      expect(timesIn(back.text, MAIN)).toBe(1);
      expect(log.count('initialize')).toBe(1);
      expect(log.count('session/resume')).toBe(0);
    },
  );

  it('still restarts when the custom instructions in the launch settings change', async () => {
    const { target, log } = claudeChat();
    await send(target, { spark: told(MAIN) });
    await send(target, { spark: { ...told(MAIN), agentInstructions: 'New instructions.' } });
    expect(log.count('initialize')).toBe(2);
    expect(log.count('session/resume')).toBe(1);
  });

  it('moves from Plan to Build on one process and tells the build instructions', async () => {
    const { target, log } = claudeChat();
    const project = mkdtempSync(join(store, 'project-'));
    const inProject = { mode: 'default', project, approvals };
    await send(target, { ...inProject, plansFirst: true, spark: told('Ask in text.') });
    const build = await send(target, { ...inProject, spark: told('Ask with the tool.') });

    expect(build.text).toContain('mode=default');
    expect(timesIn(build.text, 'Ask with the tool.')).toBe(1);
    expect(log.count('initialize')).toBe(1);
  });

  it('tells them again after the turn that carried them was stopped', async () => {
    const { target } = claudeChat();
    await send(target, { spark: told(MAIN) });
    const stop = new AbortController();
    await send(target, {
      prompt: '#slow',
      spark: told(FEATURE),
      signal: stop.signal,
      onOutput: (output) => {
        if (output.kind === 'text_delta') stop.abort();
      },
    });

    const next = await send(target, { spark: told(FEATURE) });
    const after = await send(target, { spark: told(FEATURE) });

    expect(timesIn(next.text, FEATURE)).toBe(1);
    expect(after.text).not.toContain(FEATURE);
  });

  it('corrects them when they change back after the turn that carried them was stopped', async () => {
    const { target } = claudeChat();
    await send(target, { spark: told(MAIN) });
    const stop = new AbortController();
    await send(target, {
      prompt: '#slow',
      spark: told(FEATURE),
      signal: stop.signal,
      onOutput: (output) => {
        if (output.kind === 'text_delta') stop.abort();
      },
    });

    const back = await send(target, { spark: told(MAIN) });
    const after = await send(target, { spark: told(MAIN) });

    expect(timesIn(back.text, MAIN)).toBe(1);
    expect(after.text).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
  });

  it('sends them before a slash command, which stays last so it still runs', async () => {
    const { target, log } = claudeChat();
    await send(target, { spark: told(MAIN) });
    target.session = { ...target.session!, commands: ['review'] };

    const command = await send(target, { prompt: '/review src', spark: told(FEATURE) });

    expect(command.text.indexOf(FEATURE)).toBeGreaterThan(-1);
    expect(command.text.trimEnd().endsWith('/review src')).toBe(true);
    expect(log.count('initialize')).toBe(1);
  });

  it('leaves them for the next message when Spark compacts the session first', async () => {
    const { target } = claudeChat();
    await send(target, { spark: told(MAIN) });
    const compacting = await send(target, {
      prompt: '/compact',
      compacts: true,
      spark: told(FEATURE),
    });
    const next = await send(target, { spark: told(FEATURE) });

    expect(compacting.text).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
    expect(timesIn(next.text, FEATURE)).toBe(1);
  });

  it('leaves them for the next message when the agent continued on its own first', async () => {
    const { target, log } = claudeChat();
    const cycles: string[] = [];
    target.provider.sessions?.onCycle((id) => cycles.push(id));
    await send(target, { prompt: '#later', spark: told(MAIN) });
    await waitFor(() => cycles.length > 0);

    const continued = await send(target, { continuation: true, spark: told(FEATURE) });
    const next = await send(target, { spark: told(FEATURE) });

    expect(continued.text).toBe('Woke up on my own: checked.');
    expect(timesIn(next.text, FEATURE)).toBe(1);
    expect(log.count('initialize')).toBe(1);
  });
});
