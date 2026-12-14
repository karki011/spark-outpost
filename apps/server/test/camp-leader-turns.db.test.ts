import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionEvent, Teammate } from '@spark-outpost/contracts';
import { resolveRunTarget } from '../src/api/run-target.ts';
import { handoffNote } from '../src/agents/acp/session-open.ts';
import { CHANGED_INSTRUCTIONS_HEADING } from '../src/agents/acp/session-prompt.ts';
import { openCampConversation } from '../src/persistence/camp-conversations.ts';
import { setCampLeader } from '../src/persistence/camp-leader.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { getConversationDetail, sendUserMessage } from '../src/persistence/conversations.ts';
import { getRun } from '../src/persistence/runs.ts';
import { createTeammate, deleteTeammate } from '../src/persistence/teammates.ts';
import { createProject } from '../src/projects/projects.ts';
import { SESSION_HANDOFF_HEADING } from '../src/workflow/session-brief.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { auditOf, cardsOf, driveToEnd, gitRepo, removeRepo } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

const HAIKU = 'Answer every question as a haiku.';
const LISTS_SESSIONS = {
  FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ resume: {}, close: {}, list: {} }),
};

let t: TestDb;
let root: string;
let store: string;
let worker: Worker;
let projectId: string;
let conversationId: string;

function startWorker(): Worker {
  return startTurnWorker(t, { sessions: store, agentEnv: LISTS_SESSIONS });
}

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
  store = mkdtempSync(join(tmpdir(), 'fake-acp-camp-leader-'));
  await connectAgents(t);
  worker = startWorker();
  projectId = (await createProject(t.db, t.workspaceId, root)).project.id;
  conversationId = await openCampConversation(t.db, t.workspaceId, projectId);
  await updateChatSettings(t.db, conversationId, {
    provider: 'claude',
    agentMode: 'default',
    level: 'hands-off',
  });
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
  await removeRepo(root);
  rmSync(store, { recursive: true, force: true });
});

function spark(input: Partial<Parameters<typeof createTeammate>[2]> & { name: string }) {
  return createTeammate(t.db, t.workspaceId, {
    role: '',
    provider: null,
    model: null,
    effort: null,
    agentMode: null,
    level: null,
    instructions: '',
    projectIds: [],
    ...input,
  });
}

async function send(text: string): Promise<string> {
  const target = await resolveRunTarget({ db: t.db, workspaceId: t.workspaceId }, conversationId);
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: randomUUID(), content: text },
    target,
  );
  return sent.run.id;
}

async function turn(text: string): Promise<string> {
  const runId = await send(text);
  const { run } = await driveToEnd(t, conversationId, runId, undefined, 90_000);
  expect(run.status).toBe('succeeded');
  return runId;
}

async function events(runId: string): Promise<SessionEvent[]> {
  const { rows } = await t.db.query<{ body: SessionEvent }>(
    'SELECT body FROM provider_session_events WHERE run_id = $1 ORDER BY at, id',
    [runId],
  );
  return rows.map((row) => row.body);
}

async function steps(runId: string): Promise<string[]> {
  const { rows } = await t.db.query<{ name: string }>(
    `SELECT payload->>'stepName' AS name FROM run_events
     WHERE run_id = $1 AND type = 'STEP_STARTED' ORDER BY seq`,
    [runId],
  );
  return rows.map((row) => row.name);
}

async function replies(): Promise<string[]> {
  const detail = await getConversationDetail(t.db, conversationId);
  return detail!.messages
    .filter((message) => message.role === 'assistant')
    .map((message) => message.content);
}

async function sentToAgent(runId: string): Promise<string> {
  const entries = await auditOf(t, runId);
  return JSON.stringify(
    entries.filter((entry) => entry.direction === 'to_agent').map((entry) => entry.payload),
  );
}

function seededPrompts(): string {
  return readdirSync(store)
    .filter((file) => file.endsWith('.json') && !file.endsWith('.config.json'))
    .flatMap(
      (file) =>
        (JSON.parse(readFileSync(join(store, file), 'utf8')) as { prompts: string[] }).prompts,
    )
    .join('\n');
}

function lead(leader: Teammate | null) {
  return setCampLeader(t.db, t.workspaceId, projectId, leader?.id ?? null);
}

describe('a camp leader and the camp conversation’s agent session', { timeout: 240_000 }, () => {
  it('resumes the session of a started camp conversation and gives it the leader’s instructions once', async () => {
    const first = await turn('What is in notes.txt?');
    const juniper = await spark({ name: 'Juniper', instructions: HAIKU });

    expect(await lead(juniper)).toMatchObject({ changed: true });
    const second = await turn('And what else?');
    expect(await lead(juniper)).toMatchObject({ changed: false });
    const third = await turn('Anything more?');

    expect((await events(first)).map((event) => event.event)).toEqual(['open']);
    expect((await events(second)).map((event) => event.event)).toEqual(['resume']);
    expect((await events(third)).map((event) => event.event)).toEqual(['resume']);
    const said = await replies();
    expect(said[0]).not.toContain(HAIKU);
    expect(said[1]).toContain(CHANGED_INSTRUCTIONS_HEADING);
    expect(said[1]).toContain(HAIKU);
    expect(said[1]).toContain('Juniper');
    expect(said[2]).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
  });

  it('keeps the leader’s instructions across a restart of the worker', async () => {
    await turn('What is in notes.txt?');
    await lead(await spark({ name: 'Juniper', instructions: HAIKU }));
    await worker.stop();
    worker = startWorker();

    const second = await turn('And what else?');

    expect((await events(second)).map((event) => event.event)).toEqual(['resume']);
    expect((await replies())[1]).toContain(HAIKU);
  });

  it('tells the session when the leader changes mid-work and when its Spark is deleted', async () => {
    const juniper = await spark({ name: 'Juniper', instructions: HAIKU });
    await lead(juniper);
    await turn('What is in notes.txt?');
    const pip = await spark({ name: 'Pip', instructions: 'Name the file you read first.' });

    await lead(pip);
    const second = await turn('And what else?');
    await deleteTeammate(t.db, t.workspaceId, pip.id);
    const third = await turn('Anything more?');

    expect((await events(second)).map((event) => event.event)).toEqual(['resume']);
    expect((await events(third)).map((event) => event.event)).toEqual(['resume']);
    const said = await replies();
    expect(said[1]).toContain('Name the file you read first.');
    expect(said[1]).not.toContain(HAIKU);
    expect(said[2]).toContain(CHANGED_INSTRUCTIONS_HEADING);
    expect(said[2]).not.toContain('Name the file you read first.');
  });

  it('runs a camp conversation with no leader exactly as before', async () => {
    const first = await turn('What is in notes.txt?');
    const second = await turn('And what else?');

    expect((await events(first)).map((event) => event.event)).toEqual(['open']);
    expect((await events(second)).map((event) => event.event)).toEqual(['resume']);
    expect((await replies()).join('\n')).not.toContain(CHANGED_INSTRUCTIONS_HEADING);
    expect(await sentToAgent(first)).not.toContain('Standing instructions from the user for');
  });
});

describe('a leader on another agent', { timeout: 240_000 }, () => {
  it('lets the running turn finish on the old agent and starts the next one on the new agent with the handoff', async () => {
    await turn('What is in notes.txt?');
    const running = await send('Write the note. #write');
    await eventually(async () =>
      (await cardsOf(t, conversationId)).some((card) => card.status === 'pending'),
    );
    const cedar = await spark({ name: 'Cedar', provider: 'codex', instructions: HAIKU });

    await lead(cedar);

    expect((await getRun(t.db, running))?.status).toBe('awaiting_approval');
    const finished = await driveToEnd(t, conversationId, running, undefined, 90_000);
    expect(finished.run).toMatchObject({ status: 'succeeded', provider: 'claude' });
    expect((await events(running)).map((event) => [event.event, event.agentKey])).toEqual([
      ['resume', 'chat:claude'],
    ]);

    const next = await turn('Where are we?');

    expect((await getRun(t.db, next))?.provider).toBe('codex');
    expect(await events(next)).toMatchObject([
      { event: 'open', reason: 'the agent changed', handoff: true, agentKey: 'chat:codex' },
    ]);
    expect(await steps(next)).toContain(handoffNote('the agent changed'));
    expect(seededPrompts()).toContain(SESSION_HANDOFF_HEADING);
    expect(await sentToAgent(next)).toContain(join('sparks', cedar.id));
    const detail = await getConversationDetail(t.db, conversationId);
    expect(detail!.messages.filter((message) => message.role === 'user')).toHaveLength(3);
  });
});
