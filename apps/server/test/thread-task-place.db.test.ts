import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { askTurnFacts } from '../src/threads/asks.ts';
import { addThread, emptyChat } from './thread-fixtures.ts';
import { startTask } from './thread-report-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

describe('where a thread’s task says it works', () => {
  it('follows the thread’s work place', async () => {
    const parent = await emptyChat(t, 'Checkout rework');
    const inWorktree = await addThread(t, parent, 'Orders API');
    const inCheckout = await addThread(t, parent, 'Docs');
    await t.db.query(`UPDATE conversations SET work_place = 'checkout' WHERE id = $1`, [
      inCheckout,
    ]);

    const worktreeTask = await startTask(t, inWorktree);
    const checkoutTask = await startTask(t, inCheckout);

    expect((await askTurnFacts(t.db, worktreeTask.askId))?.place).toBe('worktree');
    expect((await askTurnFacts(t.db, checkoutTask.askId))?.place).toBe('checkout');
  });
});
