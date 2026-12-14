import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CampMoveKind } from '@spark-outpost/contracts';
import { campPromptScope } from '../src/persistence/camp-moves.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { addThread, emptyChat, turnIn } from './thread-fixtures.ts';
import { parentChat, projectAt } from './thread-plan-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let app: ReturnType<typeof createTestApp>;
let shop: { id: string; root: string };
let infra: { id: string; root: string };

beforeEach(async () => {
  t = await createTestDb();
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-camp-move-')));
  app = createTestApp(t, { fixedRunProvider: null });
  await connectCliProvider(t, 'claude');
  shop = await projectAt(t, scratch, 'shop');
  infra = await projectAt(t, scratch, 'infra');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

const send = (method: 'get' | 'patch' | 'post', path: string, body?: object) => {
  const call = request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN);
  return body ? call.send(body) : call;
};

const move = (id: string, projectIds: string[], kind: CampMoveKind = 'move') =>
  send('patch', `/api/conversations/${id}/settings`, { projectIds, move: kind }).expect(200);

async function campOf(projectId: string): Promise<string | null> {
  const { rows } = await t.db.query<{ camp_conversation_id: string | null }>(
    'SELECT camp_conversation_id FROM projects WHERE id = $1',
    [projectId],
  );
  return rows[0]?.camp_conversation_id ?? null;
}

async function pinned(id: string): Promise<boolean> {
  const { rows } = await t.db.query<{ pinned: boolean }>(
    'SELECT pinned_at IS NOT NULL AS pinned FROM conversations WHERE id = $1',
    [id],
  );
  return rows[0]?.pinned ?? false;
}

async function replied(conversationId: string, reply: string): Promise<string> {
  const runId = await turnIn(t, conversationId, 'succeeded');
  await t.db.query(
    `INSERT INTO messages (id, conversation_id, role, content, run_id, final_reply)
     VALUES ($1, $2, 'assistant', $3, $4, $3)`,
    [randomUUID(), conversationId, reply, runId],
  );
  return runId;
}

async function detail(id: string) {
  return (await send('get', `/api/conversations/${id}`).expect(200)).body;
}

describe('Move to camp', () => {
  it('makes the chat the camp conversation of a camp that has none, and Undo puts it back', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    await turnIn(t, chat, 'succeeded');

    await move(chat, [infra.id]);
    expect(await campOf(infra.id)).toBe(chat);
    expect(await pinned(chat)).toBe(true);
    const moved = await detail(chat);
    expect(moved.campMoves).toEqual([expect.objectContaining({ fromName: null, toName: 'infra' })]);

    await move(chat, [], 'undo');
    expect(await campOf(infra.id)).toBeNull();
    expect(await pinned(chat)).toBe(false);
    expect((await detail(chat)).campMoves).toBeUndefined();
  });

  it('leaves a camp conversation in place and the moved chat a thread', async () => {
    const lead = await parentChat(t, shop);
    const chat = await emptyChat(t, 'Apple Pay');
    await move(chat, [shop.id]);
    expect(await campOf(shop.id)).toBe(lead.id);
    expect(await pinned(chat)).toBe(false);
  });

  it('keeps a pin the user set when the move is undone', async () => {
    const chat = await emptyChat(t, 'Pinned by hand');
    await t.db.query('UPDATE conversations SET pinned_at = now() WHERE id = $1', [chat]);
    await move(chat, [infra.id]);
    expect(await campOf(infra.id)).toBe(chat);
    await move(chat, [], 'undo');
    expect(await campOf(infra.id)).toBeNull();
    expect(await pinned(chat)).toBe(true);
  });

  it('never makes a thread with a parent the camp conversation', async () => {
    const lead = await parentChat(t, shop);
    const thread = await addThread(t, lead.id, 'Receipts');
    await move(thread, [infra.id]);
    expect(await campOf(infra.id)).toBeNull();
  });

  it('releases the camp a camp conversation leaves', async () => {
    const lead = await parentChat(t, shop);
    await move(lead.id, [infra.id, shop.id]);
    expect(await campOf(shop.id)).toBeNull();
    expect(await campOf(infra.id)).toBe(lead.id);
  });

  it('drops the pin a move added when the chat later moves out of the camp it leads', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    await move(chat, [infra.id]);
    await move(chat, []);
    expect(await campOf(infra.id)).toBeNull();
    expect(await pinned(chat)).toBe(false);
  });

  it('keeps the move pin through an undone move out, so a later move out drops it', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    await move(chat, [infra.id]);
    await move(chat, []);
    await move(chat, [infra.id], 'undo');
    expect(await campOf(infra.id)).toBe(chat);
    expect(await pinned(chat)).toBe(true);
    await move(chat, []);
    expect(await pinned(chat)).toBe(false);
  });

  it('releases the camp when its conversation leaves it without a move, and keeps it on a reorder', async () => {
    const chat = await emptyChat(t, 'Lead');
    await move(chat, [infra.id]);
    await send('patch', `/api/conversations/${chat}/settings`, {
      projectIds: [shop.id, infra.id],
    }).expect(200);
    expect(await campOf(infra.id)).toBe(chat);
    await send('patch', `/api/conversations/${chat}/settings`, { projectIds: [] }).expect(200);
    expect(await campOf(infra.id)).toBeNull();
    expect(await pinned(chat)).toBe(false);
  });

  it('gives a camp one conversation when two chats move in at once', async () => {
    const first = await emptyChat(t, 'First');
    const second = await emptyChat(t, 'Second');
    await Promise.all([move(first, [infra.id]), move(second, [infra.id])]);
    const camp = await campOf(infra.id);
    expect([first, second]).toContain(camp);
    const { rows } = await t.db.query<{ pinned: number }>(
      'SELECT count(*)::int AS pinned FROM conversations WHERE id = ANY($1) AND pinned_at IS NOT NULL',
      [[first, second]],
    );
    expect(rows[0]?.pinned).toBe(1);
  });

  it('picks no camp conversation when the composer links a project', async () => {
    const chat = await emptyChat(t, 'Composer');
    await send('patch', `/api/conversations/${chat}/settings`, { projectIds: [infra.id] }).expect(
      200,
    );
    expect(await campOf(infra.id)).toBeNull();
  });
});

describe('the Move to a camp? line', () => {
  it('shows when the latest reply of a chat with no camp asks, names the camp, and Not now keeps it away', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    const runId = await replied(
      chat,
      'Done.\n\nMove to a camp: the receipts email and refund page ship separately in infra.',
    );
    expect((await detail(chat)).campMoveOffer).toEqual({
      runId,
      reason: 'The receipts email and refund page ship separately in infra.',
      suggestedProjectId: infra.id,
    });

    await send('post', `/api/conversations/${chat}/camp-offer/dismiss`, { runId }).expect(204);
    expect((await detail(chat)).campMoveOffer).toBeUndefined();
  });

  it('goes away once the chat is in a camp or a later turn does not ask', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    await replied(chat, 'Move to a camp: two pieces.');
    await move(chat, [shop.id]);
    expect((await detail(chat)).campMoveOffer).toBeUndefined();

    const other = await emptyChat(t, 'Other');
    await replied(other, 'Move to a camp: two pieces.');
    await replied(other, 'All done here.');
    expect((await detail(other)).campMoveOffer).toBeUndefined();
  });

  it('stays away after the user moves the chat out of a camp, until a later turn asks again', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    await replied(chat, 'Move to a camp: two pieces in infra.');
    await move(chat, [infra.id]);
    await move(chat, []);
    expect((await detail(chat)).campMoveOffer).toBeUndefined();

    const later = await replied(chat, 'Move to a camp: still two pieces.');
    expect((await detail(chat)).campMoveOffer).toMatchObject({ runId: later });
  });

  it('comes back when the move into a camp is undone', async () => {
    const chat = await emptyChat(t, 'Apple Pay');
    const runId = await replied(chat, 'Move to a camp: two pieces in infra.');
    await move(chat, [infra.id]);
    await move(chat, [], 'undo');
    expect((await detail(chat)).campMoveOffer).toMatchObject({ runId });
  });

  it('is never offered to a thread or a chat in a camp', async () => {
    const lead = await parentChat(t, shop);
    const thread = await addThread(t, lead.id, 'Receipts');
    expect((await campPromptScope(t.db, thread)).offersMove).toBe(false);
    expect(await campPromptScope(t.db, lead.id)).toEqual({ offersMove: false, projectId: shop.id });
    expect(await campPromptScope(t.db, await emptyChat(t, 'Loose'))).toEqual({
      offersMove: true,
      projectId: null,
    });
  });

  it('refuses to dismiss a run from another chat', async () => {
    const chat = await emptyChat(t, 'Mine');
    const other = await emptyChat(t, 'Other');
    const runId = await replied(other, 'Move to a camp: split.');
    await send('post', `/api/conversations/${chat}/camp-offer/dismiss`, { runId }).expect(400);
  });
});
