import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listAllThreads } from '../src/persistence/all-threads.ts';
import { listAttentionItems } from '../src/persistence/attention-items.ts';
import { nativeTerminalRow, type NativeTerminalRow } from '../src/persistence/native-terminals.ts';
import type { LiveSession } from '../src/terminal/native-runtime-types.ts';
import { MENU_POLLS, MENU_REASON, watchScreenWaits } from '../src/terminal/native-screen-wait.ts';
import { STARTING_REASON } from '../src/terminal/native-launch-checks.ts';
import { setNativeTerminalState } from '../src/persistence/native-terminal-turns.ts';
import { projectAt } from './thread-plan-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

const TRUST_PROMPT = [
  'Quick safety check: Is this a project you created or one you trust?',
  '❯ No, exit',
  '  Yes, I trust this folder and its repository',
  'enter to confirm · esc to cancel',
].join('\n');
const PROMPT = '❯ \n? for shortcuts';
const REASON = STARTING_REASON;

let t: TestDb;
let scratch: string;
let shop: { id: string; root: string };

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-screen-wait-')));
  shop = await projectAt(t, scratch, 'shop');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

async function launchedTerminal(): Promise<NativeTerminalRow> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO conversations (id, workspace_id, title, session_type, terminal_provider)
     VALUES ($1, $2, 'Terminal', 'terminal', 'claude')`,
    [id, t.workspaceId],
  );
  await t.db.query(
    'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
    [id, shop.id],
  );
  await t.db.query(
    `INSERT INTO native_terminal_sessions (id, conversation_id, provider, state, cwd, label, reason)
     VALUES ($1, $2, 'claude', 'unknown', '/work', 'Claude', $3)`,
    [randomUUID(), id, REASON],
  );
  return (await nativeTerminalRow(t.db, id))!;
}

async function statusOf(conversationId: string) {
  const rows = await listAllThreads(t.db, t.workspaceId, { statuses: [], camp: null });
  return rows.find((row) => row.id === conversationId)?.status;
}

async function attentionKeys(conversationId: string): Promise<string[]> {
  const items = await listAttentionItems(t.db, t.workspaceId, conversationId);
  return items.map((item) => item.key.split(':')[0]!);
}

describe('a Terminal session whose CLI shows a menu before any hook', () => {
  it('shows Needs you while the folder-trust prompt is up, then goes back', async () => {
    const row = await launchedTerminal();
    let screen = TRUST_PROMPT;
    const session = { row: { ...row, state: 'starting' } } as unknown as LiveSession;
    const live = new Map([[row.conversation_id, session]]);
    const watch = watchScreenWaits({
      db: t.db,
      live,
      terminals: { screen: async () => screen },
      enqueue: (_session, work) => work(),
      intervalMs: 60_000,
    });
    try {
      expect(await statusOf(row.conversation_id)).toBe('working');
      for (let poll = 0; poll < MENU_POLLS; poll++) await watch.check();

      expect(await nativeTerminalRow(t.db, row.conversation_id)).toMatchObject({
        state: 'waiting_for_input',
        reason: MENU_REASON,
      });
      expect(await statusOf(row.conversation_id)).toBe('needs_you');
      expect(await attentionKeys(row.conversation_id)).toEqual(['terminal']);

      screen = PROMPT;
      await watch.check();

      expect(await nativeTerminalRow(t.db, row.conversation_id)).toMatchObject({
        state: 'unknown',
        reason: REASON,
      });
      expect(await statusOf(row.conversation_id)).toBe('working');
    } finally {
      watch.stop();
    }
  });

  it('keeps Needs you when a hook asks a question while the menu is up', async () => {
    const row = await launchedTerminal();
    let screen = TRUST_PROMPT;
    const session = { row: { ...row } } as unknown as LiveSession;
    const watch = watchScreenWaits({
      db: t.db,
      live: new Map([[row.conversation_id, session]]),
      terminals: { screen: async () => screen },
      enqueue: (_session, work) => work(),
      intervalMs: 60_000,
    });
    try {
      for (let poll = 0; poll < MENU_POLLS; poll++) await watch.check();
      session.hookWaits = 1;
      screen = PROMPT;
      await watch.check();
      await watch.check();

      expect((await nativeTerminalRow(t.db, row.conversation_id))?.state).toBe('waiting_for_input');
      expect(await statusOf(row.conversation_id)).toBe('needs_you');
      expect(await attentionKeys(row.conversation_id)).toEqual(['terminal']);
    } finally {
      watch.stop();
    }
  });

  it('leaves a question a hook reported first to the hooks, before and after its menu', async () => {
    const row = await launchedTerminal();
    await setNativeTerminalState(t.db, { ...row, state: 'waiting_for_input' });
    let screen = TRUST_PROMPT;
    const session = { row: { ...row, state: 'waiting_for_input' }, hookWaits: 1 };
    const watch = watchScreenWaits({
      db: t.db,
      live: new Map([[row.conversation_id, session as unknown as LiveSession]]),
      terminals: { screen: async () => screen },
      enqueue: (_session, work) => work(),
      intervalMs: 60_000,
    });
    for (let poll = 0; poll < MENU_POLLS; poll++) await watch.check();
    screen = PROMPT;
    await watch.check();
    watch.stop();

    expect((await nativeTerminalRow(t.db, row.conversation_id))?.state).toBe('waiting_for_input');
  });

  it('tries the restore again when writing it failed', async () => {
    const row = await launchedTerminal();
    let screen = TRUST_PROMPT;
    let failConnect = false;
    const db = new Proxy(t.db, {
      get(target, key, receiver) {
        if (key === 'connect' && failConnect)
          return () => Promise.reject(new Error('connection lost'));
        const value = Reflect.get(target, key, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const session = { row: { ...row } } as unknown as LiveSession;
    const watch = watchScreenWaits({
      db,
      live: new Map([[row.conversation_id, session]]),
      terminals: { screen: async () => screen },
      enqueue: (_session, work) => work(),
      intervalMs: 60_000,
    });
    for (let poll = 0; poll < MENU_POLLS; poll++) await watch.check();
    screen = PROMPT;
    failConnect = true;
    await watch.check();
    expect((await nativeTerminalRow(t.db, row.conversation_id))?.state).toBe('waiting_for_input');
    failConnect = false;
    await watch.check();
    watch.stop();

    expect((await nativeTerminalRow(t.db, row.conversation_id))?.state).toBe('unknown');
  });

  it('leaves a session alone when its screen can’t be read', async () => {
    const row = await launchedTerminal();
    const session = { row } as unknown as LiveSession;
    const watch = watchScreenWaits({
      db: t.db,
      live: new Map([[row.conversation_id, session]]),
      terminals: { screen: async () => null },
      enqueue: (_session, work) => work(),
      intervalMs: 60_000,
    });
    for (let poll = 0; poll < MENU_POLLS + 1; poll++) await watch.check();
    watch.stop();

    expect((await nativeTerminalRow(t.db, row.conversation_id))?.state).toBe('unknown');
  });
});
