import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions, type AgentDefinition } from '../src/agents/acp/agents.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import { SESSION_HANDOFF_HEADING } from '../src/workflow/session-brief.ts';
import type {
  ConversationTurn,
  ProviderOutput,
  SessionTarget,
  StoredSession,
} from '../src/providers/provider.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { FAKE_ACP_LAUNCH as launch, replyText } from './fake-acp-support.ts';

const definition: AgentDefinition = {
  ...agentDefinitions.codex,
  name: 'Fake',
  ...FAKE_AGENT_MODES,
};
const root = mkdtempSync(join(tmpdir(), 'fake-acp-container-'));
const workdir = join(root, 'workdir');
afterAll(() => rmSync(root, { recursive: true, force: true }));

function containerWith(name: string) {
  const store = join(root, name);
  const provider = createAcpProvider({
    definition,
    launch,
    cancelGraceMs: 2_000,
    env: {
      ...childEnvironment(process.env),
      FAKE_ACP_SESSION_STORE: store,
      FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ resume: {}, list: {} }),
    },
  });
  return { store, provider };
}

type Container = ReturnType<typeof containerWith>;

const history: ConversationTurn[] = [
  { role: 'user', content: 'first question' },
  { role: 'assistant', content: 'first answer' },
];

async function turn(container: Container, prompt: string, session: SessionTarget) {
  const outputs: ProviderOutput[] = [];
  for await (const output of container.provider.run({
    prompt,
    history,
    settings: { method: 'cli', model: null, modelLabel: null, effort: null },
    signal: new AbortController().signal,
    session,
  })) {
    outputs.push(output);
  }
  const opened = outputs.find((output) => output.kind === 'session');
  return { text: replyText(outputs), opened };
}

async function firstSession(container: Container): Promise<StoredSession> {
  const first = await turn(container, 'Remember PELICAN', {
    workdir,
    resume: null,
    freshReason: null,
  });
  if (first.opened?.kind !== 'session') throw new Error('No session was reported.');
  return {
    sessionId: first.opened.sessionId,
    cwd: first.opened.cwd,
    additionalDirectories: first.opened.additionalDirectories,
  };
}

describe('a job continuing in a fresh container', { timeout: 30_000 }, () => {
  it('falls back to a fresh session with the history when the session files are absent', async () => {
    const stored = await firstSession(containerWith('container-a'));
    const next = await turn(containerWith('container-b'), 'What word?', {
      workdir,
      resume: stored,
      freshReason: null,
    });
    expect(next.opened).toMatchObject({
      continued: false,
      freshReason: 'the agent no longer has the earlier session',
    });
    expect(next.text).toContain('User: first question');
    expect(next.text).not.toContain('PELICAN');
  });

  it('sends the handoff instead of the history when Spark prepared one', async () => {
    const stored = await firstSession(containerWith('handoff-a'));
    const next = await turn(containerWith('handoff-b'), 'What word?', {
      workdir,
      resume: stored,
      freshReason: null,
      handoff: `${SESSION_HANDOFF_HEADING}\n\nGoal: remember PELICAN`,
    });
    expect(next.opened).toMatchObject({ continued: false });
    expect(next.text).toContain(SESSION_HANDOFF_HEADING);
    expect(next.text).not.toContain('User: first question');
  });

  it('resumes once the session files are restored to the same place', async () => {
    const before = containerWith('restore-a');
    const stored = await firstSession(before);
    const after = containerWith('restore-b');
    cpSync(before.store, after.store, { recursive: true });
    const next = await turn(after, 'What word? #recall', {
      workdir,
      resume: stored,
      freshReason: null,
    });
    expect(next.opened).toMatchObject({ continued: true, sessionId: stored.sessionId });
    expect(next.text).toContain('Remember PELICAN');
    expect(next.text.split('User: first question')).toHaveLength(2);
  });

  it('starts fresh when the restored files are used from another working directory', async () => {
    const before = containerWith('moved-a');
    const stored = await firstSession(before);
    const after = containerWith('moved-b');
    cpSync(before.store, after.store, { recursive: true });
    const next = await turn(after, 'What word?', {
      workdir,
      resume: { ...stored, cwd: join(root, 'other-path') },
      freshReason: null,
    });
    expect(next.opened).toMatchObject({ continued: false, freshReason: 'repos changed' });
  });

  it('asks the agent to reopen from another folder on a chat turn', async () => {
    const before = containerWith('any-folder-a');
    const stored = await firstSession(before);
    const after = containerWith('any-folder-b');
    cpSync(before.store, after.store, { recursive: true });
    const next = await turn(after, 'What word? #recall', {
      workdir: join(root, 'other-path'),
      resume: { ...stored, anyFolder: true },
      freshReason: null,
    });
    expect(next.opened).toMatchObject({ continued: true, sessionId: stored.sessionId });
    expect(next.text).toContain('Remember PELICAN');
  });
});
