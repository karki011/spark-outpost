import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MemoryCommandResult, SparkMemoryView, Teammate } from '@spark-outpost/contracts';
import { applyMemoryCommand, type AppliedCommand } from '../src/memory/command.ts';
import { sparkMemoryView } from '../src/memory/spark-lines.ts';
import { createTeammate, deleteTeammate } from '../src/persistence/teammates.ts';
import { createTestApp, localClient } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let juniper: Teammate;

function spark(name: string, workspaceId = t.workspaceId) {
  return createTeammate(t.db, workspaceId, {
    name,
    role: '',
    provider: null,
    model: null,
    effort: null,
    agentMode: null,
    level: null,
    instructions: '',
    projectIds: [],
  });
}

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [t.workspaceId],
  );
  juniper = await spark('Juniper');
});

afterEach(async () => {
  await t.cleanup();
});

function toJuniper(text: string, extra: Partial<AppliedCommand> = {}): AppliedCommand {
  return {
    operationId: randomUUID(),
    target: { kind: 'spark', sparkId: juniper.id, expectedName: 'Juniper' },
    text,
    origin: { conversationId: null },
    ...extra,
  };
}

const apply = (command: AppliedCommand) => applyMemoryCommand(t.db, t.workspaceId, command);

async function texts(sparkId = juniper.id): Promise<string[]> {
  return (await sparkMemoryView(t.db, t.workspaceId, sparkId)).lines.map((line) => line.text);
}

describe('memory routes', () => {
  function api() {
    return localClient(createTestApp(t, { fixedRunProvider: null }));
  }

  const path = () => `/api/teammates/${juniper.id}/memory`;

  it('adds, lists, edits and removes one line at a time', async () => {
    const client = api();
    const added = await client
      .send('post', path(), { operationId: randomUUID(), text: 'we ship on Thursdays' })
      .expect(200);
    const { result, view } = added.body as { result: MemoryCommandResult; view: SparkMemoryView };
    expect(result.outcome).toBe('added');
    expect(view.lines).toMatchObject([{ text: 'we ship on Thursdays', source: 'user' }]);
    expect(view).toMatchObject({ maxChars: 1500, maxLines: 20, lineMaxLength: 200 });

    const edited = await client
      .send('patch', `${path()}/${result.lineId}`, { text: 'we ship on Fridays', revision: 1 })
      .expect(200);
    expect(edited.body).toMatchObject({
      outcome: 'saved',
      revision: 2,
      view: { lines: [{ text: 'we ship on Fridays', revision: 2 }] },
    });

    const unchanged = await client
      .send('patch', `${path()}/${result.lineId}`, { text: 'we ship on Fridays', revision: 2 })
      .expect(200);
    expect(unchanged.body).toMatchObject({ outcome: 'saved', revision: 2 });

    const stale = await client
      .send('patch', `${path()}/${result.lineId}`, { text: 'we ship on Mondays', revision: 1 })
      .expect(200);
    expect(stale.body).toMatchObject({
      outcome: 'conflict',
      revision: null,
      view: { lines: [{ text: 'we ship on Fridays', revision: 2 }] },
    });

    const listed = await client.get(path()).expect(200);
    expect((listed.body as SparkMemoryView).lines).toHaveLength(1);
    const removed = await client.send('delete', `${path()}/${result.lineId}`).expect(200);
    expect((removed.body as SparkMemoryView).lines).toEqual([]);
    await client.send('delete', `${path()}/${result.lineId}`).expect(404);
  });

  it('refuses an edit that repeats a line, is too long or looks like a secret', async () => {
    const client = api();
    await apply(toJuniper('tabs'));
    const second = await apply(toJuniper('spaces'));
    const edit = async (text: string) =>
      (await client.send('patch', `${path()}/${second.lineId}`, { text, revision: 1 }).expect(200))
        .body as { outcome: string; reason: string | null };

    expect(await edit('Tabs.')).toMatchObject({ outcome: 'duplicate' });
    expect(await edit('a'.repeat(201))).toMatchObject({ outcome: 'invalid', reason: 'too_long' });
    expect(await edit('token ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toMatchObject({
      outcome: 'secret',
    });
    expect(await texts()).toEqual(['tabs', 'spaces']);
  });

  it('takes a command, repeats its result and undoes it', async () => {
    const client = api();
    const command = {
      operationId: randomUUID(),
      target: { kind: 'spark', sparkId: juniper.id, expectedName: 'Juniper' },
      text: 'we ship on Thursdays',
      origin: { conversationId: null },
    };
    const first = await client.send('post', '/api/memory/commands', command).expect(200);
    const second = await client.send('post', '/api/memory/commands', command).expect(200);
    expect(second.body).toEqual(first.body);
    await client
      .send('post', '/api/memory/commands', { ...command, text: 'something else' })
      .expect(409);

    const undone = await client
      .send('post', `/api/memory/commands/${command.operationId}/undo`)
      .expect(200);
    expect(undone.body).toEqual({ operationId: command.operationId, outcome: 'undone' });
    await client.send('post', `/api/memory/commands/${randomUUID()}/undo`).expect(404);
  });

  it('answers 404 for a Spark that does not exist and 400 for a malformed command', async () => {
    const client = api();
    await client.get(`/api/teammates/${randomUUID()}/memory`).expect(404);
    await client
      .send('post', '/api/memory/commands', { operationId: 'nope', target: { kind: 'spark' } })
      .expect(400);
    await client
      .send('post', '/api/memory/commands', {
        operationId: randomUUID(),
        target: { kind: 'about_me', workspaceId: randomUUID(), source: 'user' },
        text: 'x'.repeat(4001),
        origin: { conversationId: null },
      })
      .expect(400);
  });

  it('removes a Spark’s lines with the Spark', async () => {
    await apply(toJuniper('we ship on Thursdays'));
    await deleteTeammate(t.db, t.workspaceId, juniper.id);
    const { rows } = await t.db.query('SELECT 1 FROM teammate_memory_lines');
    expect(rows).toEqual([]);
  });
});
