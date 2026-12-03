import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { modeForLegacy } from '@spark-outpost/contracts';
import { getWatch, type Watch } from '../src/persistence/pr-watches.ts';
import { trackPull } from '../src/persistence/tracked-pulls.ts';
import { startRoundWith } from '../src/pr-follow-up/deps.ts';
import { placeRound, roundFolder } from '../src/pr-follow-up/round-place.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { chatOnItsBranch, shipAccessTo, type BranchChat } from './publish-step-support.ts';
import { git, startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { driveToEnd, sendMessage } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

const BUILD = 'The divider shows the wrong day after midnight. Fix it. #build';
const SIDE_BRANCH = 'CP-52583-projects-rename';

let t: TestDb;
let base: string;
let stub: GitHubStub;
let worker: Worker;
let chats = 0;

const ghState = () => path.join(base, 'gh-state');

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-follow-up-apart-')));
  process.env.FAKE_GH_NODE = process.execPath;
  process.env.FAKE_GH_STATE = ghState();
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb();
  stub = await startGitHubStub();
  process.env.FAKE_GH_API = stub.url;
  await writeFile(ghState(), 'octo-cli');
  await connectAgents(t);
  chats += 1;
  worker = startTurnWorker(t, {
    shipAccess: shipAccessTo(stub.url),
    sessions: path.join(base, `sessions-${chats}`),
  });
});

afterEach(async () => {
  await worker.stop();
  await stub.close();
  await t.cleanup();
});

async function sidePull(chat: BranchChat): Promise<Watch> {
  git(chat.repo.root, 'branch', SIDE_BRANCH, 'main');
  git(chat.repo.root, 'push', '-q', 'origin', SIDE_BRANCH);
  const task = await t.db.query<{ id: string }>(
    'SELECT id FROM tasks WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1',
    [chat.conversationId],
  );
  const tracked = await trackPull(t.db, {
    host: 'github.com',
    owner: 'acme',
    repo: 'widgets',
    number: 9,
    workspaceId: t.workspaceId,
    conversationId: chat.conversationId,
    taskId: task.rows[0]!.id,
    url: 'https://github.com/acme/widgets/pull/9',
    branch: SIDE_BRANCH,
    via: 'agent',
    by: 'claude',
    runId: null,
    outside: false,
    followUp: true,
    base: 'main',
  });
  await t.db.query('UPDATE pr_watches SET head_sha = $2 WHERE id = $1', [
    tracked!.pull.id,
    git(chat.repo.root, 'rev-parse', SIDE_BRANCH),
  ]);
  return (await getWatch(t.db, tracked!.pull.id))!;
}

describe('a follow-up round on a branch outside the chat’s worktree', { timeout: 120_000 }, () => {
  it('fixes and pushes that branch from its own checkout and leaves the chat’s folder alone', async () => {
    const chat = await chatOnItsBranch(t, base, `widgets-${chats}`, 'hands-off');
    const first = await sendMessage(t, chat.conversationId, BUILD, {
      permission: 'do',
      level: 'hands-off',
    });
    await driveToEnd(t, chat.conversationId, first);
    const watch = await sidePull(chat);
    const chatHead = git(chat.repo.root, 'rev-parse', 'HEAD');
    const chatStatus = git(chat.repo.root, 'status', '--porcelain', '--untracked-files=no');
    const sideBefore = git(chat.repo.bare, 'rev-parse', SIDE_BRANCH);
    await placeRound(t.db, watch, { prepare: async () => undefined });

    const roundRunId = await startRoundWith(
      t.db,
      watch,
      'PR follow-up, round 1: acme/widgets#9 #build',
      {
        provider: 'claude',
        model: 'sonnet',
        effort: 'medium',
        permission: 'do',
        agentMode: modeForLegacy('claude', 'do', 'hands-off'),
        level: 'hands-off',
      },
    );
    const { run } = await driveToEnd(t, chat.conversationId, roundRunId);

    expect(run.status).toBe('succeeded');
    const folder = roundFolder(chat.repo.root, watch.id);
    const sideAfter = git(chat.repo.bare, 'rev-parse', SIDE_BRANCH);
    expect(sideAfter).not.toBe(sideBefore);
    expect(git(folder, 'rev-parse', 'HEAD')).toBe(sideAfter);
    expect(git(chat.repo.root, 'rev-parse', 'HEAD')).toBe(chatHead);
    expect(git(chat.repo.root, 'status', '--porcelain', '--untracked-files=no')).toBe(chatStatus);
    expect(git(chat.repo.root, 'branch', '--show-current')).not.toBe(SIDE_BRANCH);
  });
});
