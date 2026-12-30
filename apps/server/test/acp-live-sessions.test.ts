import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { LOST_CYCLE } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { createIdleAgents } from '../src/agents/acp/idle-agents.ts';
import type { SparkToolsAccess } from '../src/agents/acp/spark-tools.ts';
import type { PermissionGate } from '../src/providers/provider.ts';
import type { SparkScope } from '../src/spark-mcp/deps.ts';
import { chat, providerFor, send, sparkToolsOffering, store } from './acp-live-chat-support.ts';
import { methodLog, waitFor } from './live-session-support.ts';

const claude = agentDefinitions.claude;

describe('ACP provider with one live session per chat', { timeout: 30_000 }, () => {
  it('refuses a second run that starts before the first has the session, and leaves the first', async () => {
    const log = methodLog(store);
    const tools = sparkToolsOffering(() => 'same');
    const rebind: SparkToolsAccess['rebind'] = async (...args) => {
      await delay(50);
      return tools.rebind!(...args);
    };
    const target = chat(providerFor(claude, log.file, undefined, { ...tools, rebind }));
    const scope = { sparkScope: {} as SparkScope };
    await send(target, { prompt: 'one', ...scope });

    const both = await Promise.allSettled([
      send(target, { prompt: 'two', ...scope }),
      send(target, { prompt: 'three', ...scope }),
    ]);
    const refused = both.flatMap((run) => (run.status === 'rejected' ? [String(run.reason)] : []));
    expect(refused).toEqual([expect.stringContaining('still busy with another run')]);

    await send(target, { prompt: 'four', ...scope });
    expect(log.pids().size).toBe(1);
  });

  it('sends later messages to the live session without a new initialize or resume', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));

    await send(target, { prompt: 'one' });
    const second = await send(target, { prompt: 'two' });
    const third = await send(target, { prompt: 'three' });

    expect(log.methods()).toEqual([
      'initialize',
      'session/new',
      'session/prompt',
      'session/prompt',
      'session/prompt',
    ]);
    expect(log.pids().size).toBe(1);
    expect(second.text).toContain('prompt=two');
    expect(third.outputs.find((output) => output.kind === 'session')).toMatchObject({
      continued: true,
      live: true,
    });
    expect(third.outputs.filter((output) => output.kind === 'agent_info')).toEqual([
      { kind: 'agent_info', name: '@fake/fake-acp-agent', version: '1.2.3' },
    ]);
    expect(
      third.outputs.some(
        (output) => output.kind === 'step_started' && output.name === 'Continued session',
      ),
    ).toBe(true);
  });

  it('reconnects once when the preview preference changes and keeps the same chat', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    await send(target, { acpV2: false });
    const id = target.session?.sessionId;
    await send(target, { acpV2: true });
    await send(target, { acpV2: true });
    expect(log.count('initialize')).toBe(2);
    expect(log.count('session/resume')).toBe(1);
    expect(log.count('session/prompt')).toBe(3);
    expect(target.session?.sessionId).toBe(id);
  });

  it('switches the mode on the live session between messages', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));

    const project = mkdtempSync(join(store, 'project-'));
    const approvals: PermissionGate = {
      review: async () => ({ outcome: 'cancelled', note: 'Not asked' }),
    };
    const first = await send(target, { mode: 'default', project, approvals });
    const second = await send(target, { mode: 'acceptEdits', project, approvals });

    expect(first.text).toContain('mode=default');
    expect(second.text).toContain('mode=default');
    expect(log.count('initialize')).toBe(1);
  });

  it('closes and resumes when the session the chat continues is another one', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    await send(target);
    const earlier = target.session;
    target.session = null;

    await send(target);
    target.session = earlier;
    await send(target);

    expect(log.methods()).toEqual([
      'initialize',
      'session/new',
      'session/prompt',
      'session/close',
      'initialize',
      'session/new',
      'session/prompt',
      'session/close',
      'initialize',
      'session/resume',
      'session/prompt',
    ]);
  });

  it('reopens with a resume when the Spark tools offered change between messages', async () => {
    const log = methodLog(store);
    let offered = 'calendar off';
    const target = chat(
      providerFor(
        claude,
        log.file,
        undefined,
        sparkToolsOffering(() => offered),
      ),
    );
    const sparkScope = { workspaceId: crypto.randomUUID(), conversationId: null, runId: null };

    await send(target, { sparkScope });
    await send(target, { sparkScope });
    offered = 'calendar on';
    const after = await send(target, { prompt: 'after', sparkScope });

    expect(after.text).toContain('prompt=after');
    expect(log.count('initialize')).toBe(2);
    expect(log.count('session/resume')).toBe(1);
  });

  it('reopens with a resume after the live process exits between messages', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    await send(target);
    process.kill(Number([...log.pids()][0]), 'SIGKILL');
    await waitFor(() => target.provider.sessions?.conversations().length === 0);

    const after = await send(target, { prompt: 'after' });

    expect(after.text).toContain('prompt=after');
    expect(log.count('session/resume')).toBe(1);
    expect(log.pids().size).toBe(2);
  });

  it('kills the process on Stop and resumes on the next message', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    await send(target);
    const stop = new AbortController();
    await send(target, {
      prompt: '#slow',
      signal: stop.signal,
      onOutput: (output) => {
        if (output.kind === 'text_delta') stop.abort();
      },
    });
    expect(target.provider.sessions?.conversations()).toEqual([]);

    await send(target, { prompt: 'next' });

    expect(log.count('session/resume')).toBe(1);
    expect(log.pids().size).toBe(2);
  });

  it('closes an idle live session after the idle time', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file, 300));
    await send(target);

    await waitFor(() => log.count('session/close') === 1);

    expect(target.provider.sessions?.conversations()).toEqual([]);
    await send(target);
    expect(log.count('session/resume')).toBe(1);
  });

  it('asks for a run when the agent continues on its own, and records it there', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    const cycles: string[] = [];
    target.provider.sessions?.onCycle((id) => cycles.push(id));

    const first = await send(target, { prompt: '#later' });
    await waitFor(() => cycles.length > 0);
    const continued = await send(target, { continuation: true });

    expect(first.text).toBe("I'll check back on my own.");
    expect(cycles).toEqual([target.conversationId]);
    expect(continued.text).toBe('Woke up on my own: checked.');
    expect(log.count('session/prompt')).toBe(1);
    expect(log.count('initialize')).toBe(1);
  });

  it('fails the agent’s own turn when its session is already gone', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));

    await expect(send(target, { continuation: true })).rejects.toThrow(LOST_CYCLE);
    expect(log.methods()).toEqual([]);
  });

  it('records a cycle that opens with a usage update as one run, up to its real end', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    const cycles: string[] = [];
    target.provider.sessions?.onCycle((id) => cycles.push(id));

    await send(target, { prompt: '#laterlead' });
    await waitFor(() => cycles.length > 0);
    const continued = await send(target, { continuation: true });

    expect(continued.text).toBe('Woke up on my own: checked.');
  });

  it('holds a permission request that arrives between turns for the next run’s gate', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(claude, log.file));
    const cycles: string[] = [];
    target.provider.sessions?.onCycle((id) => cycles.push(id));
    const reviewed: string[] = [];
    const approvals: PermissionGate = {
      review: async (request) => {
        reviewed.push(request.title);
        return { outcome: 'selected', optionId: 'no', allowed: false, note: 'Declined by test' };
      },
    };

    const project = mkdtempSync(join(store, 'project-'));
    await send(target, { prompt: '#laterask', project, approvals });
    await waitFor(() => cycles.length > 0);
    const continued = await send(target, { continuation: true, project, approvals });

    expect(continued.text).toBe('Woke up on my own: no.');
    expect(reviewed).toHaveLength(1);
  });

  it('keeps a Codex chat on one live session too', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(agentDefinitions.codex, log.file));

    await send(target);
    await send(target);

    expect(log.count('initialize')).toBe(1);
    expect(log.count('session/prompt')).toBe(2);
  });

  it('closes every live session on closeAll', async () => {
    const log = methodLog(store);
    const provider = providerFor(claude, log.file);
    await send(chat(provider));
    await send(chat(provider));

    await provider.sessions?.closeAll();

    expect(log.count('session/close')).toBe(2);
    expect(provider.sessions?.conversations()).toEqual([]);
  });
});

describe('ACP providers sharing a limit on idle agents', { timeout: 60_000 }, () => {
  const codex = agentDefinitions.codex;
  const alive = (pid: string) => {
    try {
      process.kill(Number(pid), 0);
      return true;
    } catch {
      return false;
    }
  };

  function providersSharing(max: number, log: string) {
    const idleAgents = createIdleAgents(max);
    return [claude, codex].map((definition) =>
      providerFor(definition, log, undefined, undefined, idleAgents),
    );
  }

  it('keeps the newest idle agents across providers and closes the one idle longest', async () => {
    const log = methodLog(store);
    const [first, second] = providersSharing(2, log.file);
    const chats = [chat(first!), chat(second!), chat(first!), chat(second!)];
    for (const target of chats) await send(target);

    await waitFor(() => [...log.pids()].filter(alive).length === 2);
    expect(first!.sessions?.conversations()).toEqual([chats[2]!.conversationId]);
    expect(second!.sessions?.conversations()).toEqual([chats[3]!.conversationId]);
  });

  it('resumes the session of a chat whose idle agent was closed', async () => {
    const log = methodLog(store);
    const [first] = providersSharing(1, log.file);
    const early = chat(first!);
    const late = chat(first!);
    await send(early, { prompt: 'one' });
    const id = early.session?.sessionId;
    await send(late, { prompt: 'two' });
    await waitFor(() => first!.sessions?.conversations().length === 1);

    const again = await send(early, { prompt: 'three' });
    expect(again.text).toContain('prompt=three');
    expect(early.session?.sessionId).toBe(id);
    expect(log.count('session/resume')).toBe(1);
  });

  it('never closes an agent in the middle of a turn', async () => {
    const log = methodLog(store);
    const [first] = providersSharing(1, log.file);
    const busy = chat(first!);
    await send(busy, { prompt: 'one' });
    const stop = new AbortController();
    let words = 0;
    const working = send(busy, {
      prompt: '#slow',
      signal: stop.signal,
      onOutput: (output) => {
        if (output.kind === 'text_delta') words += 1;
      },
    });
    await waitFor(() => words > 0);

    const others = [chat(first!), chat(first!)];
    for (const target of others) await send(target);
    await waitFor(() => !first!.sessions?.conversations().includes(others[0]!.conversationId));

    const before = words;
    await waitFor(() => words > before);
    expect(first!.sessions?.conversations()).toContain(busy.conversationId);
    expect(log.count('session/resume')).toBe(0);
    stop.abort();
    await working;
  });
});
