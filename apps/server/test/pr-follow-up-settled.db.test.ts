import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { withTransaction } from '../src/persistence/db.ts';
import { feedbackFor } from '../src/persistence/pr-watches.ts';
import { reopenThread, settleThread } from '../src/persistence/thread-settle.ts';
import { insertThread } from '../src/persistence/threads.ts';
import { pollWatch } from '../src/pr-follow-up/poller.ts';
import { SETTLED_LINE } from '../src/pr-follow-up/rounds.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { fakeFeedbackGitHub, type FakeFeedbackGitHub } from './fake-github-feedback.ts';
import {
  current,
  followUpDeps,
  openPull,
  startFakeWorker,
  type OpenPull,
  type RoundCall,
} from './pr-follow-up-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { emptyChat, STARTED_WITH } from './thread-fixtures.ts';

let t: TestDb;
let base: string;
let worker: Worker;
let fake: FakeFeedbackGitHub;
let rounds: RoundCall[];
let pull: OpenPull;

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-pr-settled-')));
  t = await createTestDb();
  worker = startFakeWorker(t);
  pull = await openPull(t, base, 'settled');
  fake = fakeFeedbackGitHub({ sha: pull.sha });
  rounds = [];
  const parentConversationId = await emptyChat(t, 'Orders refactor');
  await withTransaction(t.db, (client) =>
    insertThread(client, {
      conversationId: pull.conversationId,
      parentConversationId,
      task: 'Tidy the notes.',
      stackedOn: null,
      startsAfter: [],
      startedWith: STARTED_WITH,
      approvalId: null,
    }),
  );
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
  await rm(base, { recursive: true, force: true });
});

const poll = async () => pollWatch(followUpDeps(t, fake, rounds), await current(t, pull.watch));

it('holds feedback on a settled thread’s pull request until it is reopened', async () => {
  const threadId = pull.conversationId;
  await settleThread(t.db, { threadId, by: 'user', reason: null, approvalId: null });
  fake.pull.reviewComments = [
    {
      id: 22,
      user: { login: 'alice' },
      body: 'Please handle the empty list here.',
      path: 'notes.txt',
      line: 1,
    },
  ];
  await poll();
  expect(await current(t, pull.watch)).toMatchObject({ phase: 'watching', doing: SETTLED_LINE });
  expect(rounds).toEqual([]);
  expect((await feedbackFor(t.db, pull.watch.id)).map((item) => item.state)).toEqual(['queued']);

  await reopenThread(t.db, threadId);
  await poll();
  expect(rounds).toHaveLength(1);
}, 60_000);
