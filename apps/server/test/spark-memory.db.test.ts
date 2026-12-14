import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SPARK_MEMORY_MAX_CHARS,
  SPARK_MEMORY_MAX_LINES,
  type Teammate,
} from '@spark-outpost/contracts';
import { listLines } from '../src/about-me/store.ts';
import {
  MemoryOperationExpiredError,
  MemoryOperationReusedError,
  applyMemoryCommand,
  undoMemoryCommand,
  type AppliedCommand,
} from '../src/memory/command.ts';
import { sparkMemoryView } from '../src/memory/spark-lines.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { deleteConversation } from '../src/persistence/conversation-actions.ts';
import { createTeammate, deleteTeammate, updateTeammate } from '../src/persistence/teammates.ts';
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
const undo = (operationId: string) => undoMemoryCommand(t.db, t.workspaceId, operationId);

async function texts(sparkId = juniper.id): Promise<string[]> {
  return (await sparkMemoryView(t.db, t.workspaceId, sparkId)).lines.map((line) => line.text);
}

async function receipts(): Promise<number> {
  const { rows } = await t.db.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM memory_operations',
  );
  return rows[0]!.count;
}

const hundred = (at: number) => `${at}`.padEnd(100, 'a');

describe('saving a line for a Spark', () => {
  it('adds one line and one receipt, with the chat it came from', async () => {
    const chat = (await createConversation(t.db, t.workspaceId, randomUUID())).id;
    const result = await apply(
      toJuniper('  we ship   on Thursdays. ', { origin: { conversationId: chat } }),
    );

    expect(result).toMatchObject({
      outcome: 'added',
      reason: null,
      target: { kind: 'spark', sparkId: juniper.id, name: 'Juniper' },
      undone: false,
    });
    expect(result.undoUntil).not.toBeNull();
    const view = await sparkMemoryView(t.db, t.workspaceId, juniper.id);
    expect(view.lines).toMatchObject([
      {
        id: result.lineId,
        text: 'we ship on Thursdays',
        source: 'chat',
        conversationId: chat,
        revision: 1,
        held: false,
      },
    ]);
    expect(view.usedChars).toBe('we ship on Thursdays'.length);
    expect(await receipts()).toBe(1);
  });

  it('marks a line typed outside a chat as the user’s and survives the chat’s deletion', async () => {
    const chat = (await createConversation(t.db, t.workspaceId, randomUUID())).id;
    await apply(toJuniper('from a chat', { origin: { conversationId: chat } }));
    await apply(toJuniper('typed in the editor'));
    await apply(toJuniper('unknown chat', { origin: { conversationId: randomUUID() } }));
    await deleteConversation(t.db, t.workspaceId, chat);

    const view = await sparkMemoryView(t.db, t.workspaceId, juniper.id);
    expect(view.lines).toMatchObject([
      { text: 'from a chat', source: 'chat', conversationId: null, conversationTitle: null },
      { text: 'typed in the editor', source: 'user', conversationId: null },
      { text: 'unknown chat', source: 'user', conversationId: null },
    ]);
  });

  it('reports a duplicate, whatever its case, spacing or closing punctuation', async () => {
    const first = await apply(toJuniper('We ship on Thursdays'));
    const again = await apply(toJuniper('we  ship on thursdays!'));

    expect(again).toMatchObject({ outcome: 'duplicate', lineId: first.lineId, undoUntil: null });
    expect(await texts()).toEqual(['We ship on Thursdays']);
  });

  it.each([
    ['', 'empty'],
    ['one\ntwo', 'multiline'],
    ['## Git', 'heading'],
    ['a'.repeat(201), 'too_long'],
  ])('refuses %j as invalid and never shortens it', async (text, reason) => {
    expect(await apply(toJuniper(text))).toMatchObject({
      outcome: 'invalid',
      reason,
      lineId: null,
    });
    expect(await texts()).toEqual([]);
  });

  it('refuses a line that looks like a secret and keeps no text of it', async () => {
    const secret = 'the deploy key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
    expect(await apply(toJuniper(secret))).toMatchObject({ outcome: 'secret', lineId: null });
    expect(await texts()).toEqual([]);
    const { rows } = await t.db.query('SELECT * FROM memory_operations');
    expect(JSON.stringify(rows)).not.toContain('sk-ant');
  });

  it('is full at the character limit and at the line limit, and evicts nothing', async () => {
    for (let at = 0; at < SPARK_MEMORY_MAX_CHARS / 100; at += 1) {
      expect((await apply(toJuniper(hundred(at)))).outcome).toBe('added');
    }
    expect((await apply(toJuniper('one more'))).outcome).toBe('full');
    expect(await texts()).toHaveLength(SPARK_MEMORY_MAX_CHARS / 100);

    const atlas = await spark('Atlas');
    const toAtlas = (text: string) =>
      apply(
        toJuniper(text, { target: { kind: 'spark', sparkId: atlas.id, expectedName: 'Atlas' } }),
      );
    for (let at = 0; at < SPARK_MEMORY_MAX_LINES; at += 1) {
      expect((await toAtlas(`line ${at}`)).outcome).toBe('added');
    }
    expect((await toAtlas('line twenty-one')).outcome).toBe('full');
    expect(await texts(atlas.id)).toHaveLength(SPARK_MEMORY_MAX_LINES);
  });

  it('never passes the limit when saves arrive together', async () => {
    for (let at = 0; at < SPARK_MEMORY_MAX_LINES - 1; at += 1) await apply(toJuniper(`line ${at}`));

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, at) => apply(toJuniper(`racing ${at}`))),
    );

    expect(results.filter((result) => result.outcome === 'added')).toHaveLength(1);
    expect(results.filter((result) => result.outcome === 'full')).toHaveLength(5);
    expect(await texts()).toHaveLength(SPARK_MEMORY_MAX_LINES);
  });

  it('keeps one line when the same text is saved twice at once', async () => {
    const results = await Promise.all([
      apply(toJuniper('tabs, never spaces')),
      apply(toJuniper('Tabs, never spaces.')),
    ]);

    expect(results.map((result) => result.outcome).sort()).toEqual(['added', 'duplicate']);
    expect(await texts()).toHaveLength(1);
  });
});

describe('the Spark a line is meant for', () => {
  it('saves nothing after a rename and names the Spark as it is now', async () => {
    await updateTeammate(t.db, t.workspaceId, juniper.id, { name: 'Rowan' });

    expect(await apply(toJuniper('we ship on Thursdays'))).toMatchObject({
      outcome: 'target_mismatch',
      reason: 'renamed',
      target: { kind: 'spark', sparkId: juniper.id, name: 'Rowan' },
      lineId: null,
    });
    expect(await texts()).toEqual([]);
  });

  it('ignores case and spacing in the expected name', async () => {
    const command = toJuniper('we ship on Thursdays', {
      target: { kind: 'spark', sparkId: juniper.id, expectedName: '  JUNIPER ' },
    });
    expect((await apply(command)).outcome).toBe('added');
  });

  it('saves nothing for a deleted Spark, or one recreated under the same name', async () => {
    await apply(toJuniper('an old line'));
    await deleteTeammate(t.db, t.workspaceId, juniper.id);
    const again = await spark('Juniper');

    expect(await apply(toJuniper('we ship on Thursdays'))).toMatchObject({
      outcome: 'target_mismatch',
      reason: 'missing',
      target: { kind: 'spark', sparkId: null, name: null },
    });
    expect(await texts(again.id)).toEqual([]);
    const { rows } = await t.db.query('SELECT 1 FROM teammate_memory_lines');
    expect(rows).toEqual([]);
  });

  it('saves nothing for a Spark of another workspace', async () => {
    const other = randomUUID();
    await t.db.query(`INSERT INTO workspaces (id, slug, name) VALUES ($1, $2, 'Other')`, [
      other,
      `other-${other}`,
    ]);
    const theirs = await spark('Juniper Two', other);
    const command = toJuniper('we ship on Thursdays', {
      target: { kind: 'spark', sparkId: theirs.id, expectedName: 'Juniper Two' },
    });

    expect(await apply(command)).toMatchObject({ outcome: 'target_mismatch', reason: 'missing' });
    expect(await undoMemoryCommand(t.db, other, command.operationId)).toBeNull();
    const { rows } = await t.db.query('SELECT 1 FROM teammate_memory_lines');
    expect(rows).toEqual([]);
  });
});

describe('repeating a save', () => {
  it('returns the first result for the same operation and writes nothing more', async () => {
    const command = toJuniper('we ship on Thursdays');
    const first = await apply(command);
    const [second, third] = await Promise.all([apply(command), apply(command)]);

    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(await texts()).toEqual(['we ship on Thursdays']);
    expect(await receipts()).toBe(1);
  });

  it('refuses the same operation with different input', async () => {
    const command = toJuniper('we ship on Thursdays');
    await apply(command);

    await expect(apply({ ...command, text: 'we ship on Fridays' })).rejects.toBeInstanceOf(
      MemoryOperationReusedError,
    );
    await expect(apply({ ...command, target: { kind: 'about_me' } })).rejects.toBeInstanceOf(
      MemoryOperationReusedError,
    );
    expect(await texts()).toEqual(['we ship on Thursdays']);
  });

  it('refuses a repeat after thirty days instead of saving again', async () => {
    const command = toJuniper('we ship on Thursdays');
    await apply(command);
    await t.db.query(`UPDATE memory_operations SET created_at = now() - interval '31 days'`);

    await expect(apply(command)).rejects.toBeInstanceOf(MemoryOperationExpiredError);
    expect(await texts()).toEqual(['we ship on Thursdays']);
  });

  it('keeps operation ids apart between workspaces', async () => {
    const other = randomUUID();
    await t.db.query(`INSERT INTO workspaces (id, slug, name) VALUES ($1, $2, 'Other')`, [
      other,
      `other-${other}`,
    ]);
    const theirs = await spark('Pip', other);
    const command = toJuniper('we ship on Thursdays');
    await apply(command);

    const result = await applyMemoryCommand(t.db, other, {
      ...command,
      target: { kind: 'spark', sparkId: theirs.id, expectedName: 'Pip' },
      text: 'something else',
    });
    expect(result.outcome).toBe('added');
  });

  it('holds no line text in a receipt', async () => {
    await apply(toJuniper('the phrase zanzibar-quince'));
    await apply(toJuniper('the phrase zanzibar-quince'));
    const { rows } = await t.db.query('SELECT * FROM memory_operations');
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('zanzibar');
  });
});

describe('undoing a save', () => {
  it('removes the line it added, once, and allows a deliberate retry', async () => {
    const command = toJuniper('we ship on Thursdays');
    await apply(command);

    expect(await undo(command.operationId)).toEqual({
      operationId: command.operationId,
      outcome: 'undone',
    });
    expect(await texts()).toEqual([]);
    expect((await undo(command.operationId))?.outcome).toBe('already_undone');
    expect(await apply(command)).toMatchObject({ outcome: 'added', undone: true, undoUntil: null });
    expect(await texts()).toEqual([]);
    expect((await apply(toJuniper('we ship on Thursdays'))).outcome).toBe('added');
    expect(await texts()).toEqual(['we ship on Thursdays']);
  });

  it('never removes a later edit of the line', async () => {
    const command = toJuniper('we ship on Thursdays');
    const added = await apply(command);
    const client = localClient(createTestApp(t, { fixedRunProvider: null }));
    await client
      .send('patch', `/api/teammates/${juniper.id}/memory/${added.lineId}`, {
        text: 'we ship on Fridays',
        revision: 1,
      })
      .expect(200);

    expect((await undo(command.operationId))?.outcome).toBe('changed');
    expect(await texts()).toEqual(['we ship on Fridays']);
  });

  it('never removes a line added again after the first was removed', async () => {
    const command = toJuniper('we ship on Thursdays');
    const added = await apply(command);
    const client = localClient(createTestApp(t, { fixedRunProvider: null }));
    await client.send('delete', `/api/teammates/${juniper.id}/memory/${added.lineId}`).expect(200);
    await apply(toJuniper('we ship on Thursdays'));

    expect((await undo(command.operationId))?.outcome).toBe('changed');
    expect(await texts()).toEqual(['we ship on Thursdays']);
  });

  it('does nothing for a duplicate, an old save or an unknown one', async () => {
    const first = toJuniper('we ship on Thursdays');
    const duplicate = toJuniper('we ship on Thursdays');
    await apply(first);
    await apply(duplicate);

    expect((await undo(duplicate.operationId))?.outcome).toBe('nothing');
    expect(await undo(randomUUID())).toBeNull();
    await t.db.query(`UPDATE memory_operations SET created_at = now() - interval '31 days'`);
    expect((await undo(first.operationId))?.outcome).toBe('expired');
    expect(await texts()).toEqual(['we ship on Thursdays']);
  });
});

describe('a command for About me', () => {
  const aboutMe = (text: string): AppliedCommand => ({
    operationId: randomUUID(),
    target: { kind: 'about_me' },
    text,
    origin: { conversationId: null },
  });

  it('saves through About me’s own rules and can be undone', async () => {
    const command = aboutMe('I prefer short answers.');
    const result = await apply(command);

    expect(result).toMatchObject({ outcome: 'added', target: { kind: 'about_me' } });
    expect(await listLines(t.db, t.workspaceId)).toMatchObject([
      { id: result.lineId, text: 'I prefer short answers', source: 'chat' },
    ]);
    expect((await apply(aboutMe('i prefer short answers'))).outcome).toBe('duplicate');
    expect((await undo(command.operationId))?.outcome).toBe('undone');
    expect(await listLines(t.db, t.workspaceId)).toEqual([]);
    expect((await apply(aboutMe('I prefer short answers'))).outcome).toBe('added');
  });

  it('refuses an oversized line instead of shortening it, and never touches a Spark', async () => {
    expect(await apply(aboutMe('a'.repeat(201)))).toMatchObject({
      outcome: 'invalid',
      reason: 'too_long',
    });
    expect(await listLines(t.db, t.workspaceId)).toEqual([]);
    expect(await texts()).toEqual([]);
  });

  it('leaves a line the user rewrote in Settings when an old save is undone', async () => {
    const command = aboutMe('I prefer short answers');
    const added = await apply(command);
    await t.db.query(
      `UPDATE about_me_lines SET text = 'I prefer long answers', updated_at = now() + interval '1 second'
       WHERE id = $1`,
      [added.lineId],
    );

    expect((await undo(command.operationId))?.outcome).toBe('changed');
    expect(await listLines(t.db, t.workspaceId)).toHaveLength(1);
  });
});
