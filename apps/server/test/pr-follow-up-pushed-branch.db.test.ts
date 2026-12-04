import { randomUUID } from 'node:crypto';
import { access, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { onlyRepliesOnOwnPull } from '../src/approvals/publish-policy.ts';
import { placeChat } from '../src/orchestration/chat-place.ts';
import { chatWorktreeAt } from '../src/persistence/chat-worktrees.ts';
import { isWatch, type Watch } from '../src/persistence/pr-watches.ts';
import { roundPlaceOf } from '../src/persistence/round-places.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import { syncWithPull } from '../src/pr-follow-up/branch-sync.ts';
import { startRoundWith } from '../src/pr-follow-up/deps.ts';
import {
  heldElsewhereLine,
  leftDirtyLine,
  placeRound,
  roundFolder,
  roundRemote,
  sweepRoundCheckouts,
  type PlaceOptions,
} from '../src/pr-follow-up/round-place.ts';
import { checkedOut } from '../src/pr-tracking/chat-repos.ts';
import { withFacts } from '../src/pr-tracking/status.ts';
import { withOwnHead } from '../src/pr-tracking/track.ts';
import { taskBranch } from '../src/workflow/publish-context.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { ownRepoFor } from '../src/workflow/send-context.ts';
import { createTaskRecorder } from '../src/workflow/task-recorder.ts';
import { chatOnBranch, tracked, type TrackedChat } from './pr-tracking-support.ts';
import { git } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let base: string;

const WIDGETS_7 = 'https://github.com/acme/widgets/pull/7';
const SIDE_BRANCH = 'CP-52583-projects-rename';
const HOUR_MS = 60 * 60 * 1000;
const noPrepare: PlaceOptions = { prepare: async () => undefined };

beforeEach(async () => {
  t = await createTestDb();
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-pushed-branch-')));
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
  await t.cleanup();
});

async function recordPush(chat: TrackedChat, command: string) {
  await t.db.query(
    `INSERT INTO run_commands (id, run_id, conversation_id, command, cwd, folder, live, status,
       exit_code, output)
     VALUES ($1, $2, $3, $4, './', $5, false, 'completed', 0, '')`,
    [randomUUID(), chat.runId, chat.conversationId, command, chat.root],
  );
}

async function agentOpens(chat: TrackedChat, head: string) {
  const recording = createTaskRecorder(t.db, chat.runId, 'Open the PR', async () => null);
  await recording.observe({ kind: 'step_started', name: 'gh pr create', tool: true });
  await recording.observe({
    kind: 'link',
    url: WIDGETS_7,
    title: WIDGETS_7,
    source: 'tool_output',
    head,
  });
}

async function pushedAndOpened(): Promise<{ chat: TrackedChat; watch: Watch }> {
  const chat = await chatOnBranch(t, base, 'widgets');
  git(chat.root, 'branch', SIDE_BRANCH);
  await recordPush(chat, `git push -u origin ${SIDE_BRANCH}`);
  await agentOpens(chat, SIDE_BRANCH);
  const [pull] = await tracked(t, chat.conversationId);
  if (!pull || !isWatch(pull)) throw new Error('The pull request is not followed up.');
  return { chat, watch: pull };
}

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

let sweeps = 0;

async function sweepNow() {
  sweeps += 1;
  return sweepRoundCheckouts(t.db, Date.now() + sweeps * HOUR_MS);
}

describe('a pull request the agent opened from a branch it pushed', { timeout: 60_000 }, () => {
  it('is followed up although the branch is not in the chat’s worktree', async () => {
    const { watch } = await pushedAndOpened();
    expect(watch).toMatchObject({ number: 7, branch: SIDE_BRANCH, openedVia: 'agent' });
  });

  it('is followed up from an older record that kept only a relative folder', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await t.db.query(
      `INSERT INTO run_commands (id, run_id, conversation_id, command, cwd, live, status)
       VALUES ($1, $2, $3, $4, './', false, 'completed')`,
      [randomUUID(), chat.runId, chat.conversationId, `git push origin ${SIDE_BRANCH}`],
    );
    await agentOpens(chat, SIDE_BRANCH);
    const [pull] = await tracked(t, chat.conversationId);
    expect(pull).toMatchObject({ number: 7, followUp: true });
  });

  it('is not followed up when the chat never pushed the branch', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await agentOpens(chat, SIDE_BRANCH);
    const [pull] = await tracked(t, chat.conversationId);
    expect(pull).toMatchObject({ number: 7, followUp: false });
  });

  it('is not followed up when the pushed branch is a shared one', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await recordPush(chat, 'git push origin develop');
    await agentOpens(chat, 'develop');
    const [pull] = await tracked(t, chat.conversationId);
    expect(pull).toMatchObject({ number: 7, followUp: false });
  });

  it('starts being followed up at the next poll once the push is known', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await agentOpens(chat, SIDE_BRANCH);
    const [before] = await tracked(t, chat.conversationId);
    await recordPush(chat, `git push origin ${SIDE_BRANCH}`);
    const facts = { draft: false, headSha: 'b'.repeat(40), head: SIDE_BRANCH };
    const read = await withOwnHead(t.db, before!, withFacts(before!, facts as never));
    expect(read.followUp).toBe(true);
  });
});

describe('where a round on such a pull request works', { timeout: 60_000 }, () => {
  it('checks the branch out in a folder of its own and treats it as the chat’s branch', async () => {
    const { chat, watch } = await pushedAndOpened();

    const found = await placeRound(t.db, watch, noPrepare);

    const folder = roundFolder(chat.root, watch.id);
    expect(found).toEqual({
      kind: 'placed',
      place: { path: folder, root: chat.root, main: chat.root },
    });
    expect(await checkedOut(folder)).toBe(SIDE_BRANCH);
    expect(await checkedOut(chat.root)).not.toBe(SIDE_BRANCH);
    expect(await chatWorktreeAt(t.db, folder)).toMatchObject({
      conversationId: chat.conversationId,
      projectId: chat.projectId,
      branch: SIDE_BRANCH,
      ownsBranch: true,
    });
    expect(await taskBranch(t.db, folder)).toMatchObject({ branch: SIDE_BRANCH, pull: 7 });
  });

  it('uses the same folder again for the next round', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    const again = await placeRound(t.db, watch, noPrepare);
    expect(again).toMatchObject({ place: { path: roundFolder(chat.root, watch.id) } });
  });

  it('gives the round’s run that folder in place of the chat’s worktree', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    const runId = await startRoundWith(t.db, watch, 'Round 1', { provider: 'fake' });
    const input = await loadRunInput(t.db, runId);
    expect(input.projectRoots).toEqual([roundFolder(chat.root, watch.id)]);
    const main = await loadRunInput(t.db, chat.runId);
    expect(main.projectRoots).toEqual([chat.root]);
  });

  it('keeps a child run of the round in that folder too', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    const runId = await startRoundWith(t.db, watch, 'Round 1', { provider: 'fake' });
    const childId = randomUUID();
    await t.db.query(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, parent_run_id,
         role, mode)
       SELECT $1, conversation_id, user_message_id, provider, 'queued', id, 'builder', 'do'
       FROM runs WHERE id = $2`,
      [childId, runId],
    );
    const folder = roundFolder(chat.root, watch.id);
    const child = await loadRunInput(t.db, childId);
    expect(child.projectRoots).toEqual([folder]);
    const placed = await placeChat({ db: t.db, branchPrefix: 'spark' }, child, true);
    expect(placed.input.projectRoots).toEqual([folder]);
  });

  it('works in the agent’s own scratch worktree while it still holds the branch', async () => {
    const { chat, watch } = await pushedAndOpened();
    const scratch = path.join(base, 'scratch');
    git(chat.root, 'worktree', 'add', '-q', scratch, SIDE_BRANCH);

    const found = await placeRound(t.db, watch, noPrepare);

    expect(found).toEqual({
      kind: 'placed',
      place: { path: scratch, root: chat.root, main: null },
    });
    expect(await taskBranch(t.db, scratch)).toMatchObject({ branch: SIDE_BRANCH, pull: 7 });
  });

  it('leaves the round to the user when another folder holds the branch', async () => {
    const { chat, watch } = await pushedAndOpened();
    const other = path.join(base, 'other');
    git(chat.root, 'worktree', 'add', '-q', other, SIDE_BRANCH);

    const found = await placeRound(t.db, watch, { ...noPrepare, scratch: () => false });

    expect(found).toEqual({ kind: 'lost', line: heldElsewhereLine(SIDE_BRANCH, other) });
    expect(await roundPlaceOf(t.db, watch.id)).toBeNull();
  });

  it('never deletes its folder while it holds uncommitted changes off the branch', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    const folder = roundFolder(chat.root, watch.id);
    git(folder, 'checkout', '-q', '--detach');
    await writeFile(path.join(folder, 'notes.txt'), 'unfinished\n');

    const found = await placeRound(t.db, watch, noPrepare);

    expect(found).toEqual({ kind: 'lost', line: leftDirtyLine(SIDE_BRANCH, folder) });
    expect(await readFile(path.join(folder, 'notes.txt'), 'utf8')).toBe('unfinished\n');
  });

  it('puts a clean folder that left the branch back on it', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    const folder = roundFolder(chat.root, watch.id);
    git(folder, 'checkout', '-q', '--detach');
    const found = await placeRound(t.db, watch, noPrepare);
    expect(found).toMatchObject({ kind: 'placed', place: { path: folder } });
    expect(await checkedOut(folder)).toBe(SIDE_BRANCH);
  });

  it('stays in the chat’s worktree when the branch is checked out there', async () => {
    const { chat, watch } = await pushedAndOpened();
    git(chat.root, 'checkout', '-q', SIDE_BRANCH);
    const found = await placeRound(t.db, watch, noPrepare);
    expect(found).toEqual({
      kind: 'placed',
      place: { path: chat.root, root: chat.root, main: null },
    });
  });

  it('stops counting as the chat’s branch once the pull request is closed', async () => {
    const { watch } = await pushedAndOpened();
    const found = await placeRound(t.db, watch, noPrepare);
    if (found.kind !== 'placed') throw new Error('No place.');
    await t.db.query("UPDATE pr_watches SET pr_state = 'merged' WHERE id = $1", [watch.id]);
    expect(await chatWorktreeAt(t.db, found.place.path)).toBeNull();
    expect(await taskBranch(t.db, found.place.path)).toBeNull();
  });
});

describe('the remote a round syncs from', { timeout: 60_000 }, () => {
  it('is the one the branch tracks, over the remote Ship saved for another pull request', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    git(chat.root, 'branch', SIDE_BRANCH);
    git(chat.root, 'remote', 'add', 'upstream', 'https://github.com/acme/widgets.git');
    git(chat.root, 'config', `branch.${SIDE_BRANCH}.remote`, 'upstream');
    expect(await roundRemote(chat.root, SIDE_BRANCH, 'origin')).toBe('upstream');
  });

  it('fetches a head the folder lacks from the remote the branch tracks', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    const bare = path.join(base, 'side-remote.git');
    const other = path.join(base, 'other-clone');
    git(base, 'init', '-q', '--bare', '-b', 'main', bare);
    git(chat.root, 'remote', 'add', 'upstream', bare);
    git(chat.root, 'branch', SIDE_BRANCH);
    git(chat.root, 'push', '-q', '-u', 'upstream', SIDE_BRANCH);
    git(base, 'clone', '-q', '-b', SIDE_BRANCH, bare, other);
    git(other, 'config', 'user.name', 'Test Person');
    git(other, 'config', 'user.email', 'test@example.test');
    await writeFile(path.join(other, 'notes.txt'), 'newer\n');
    git(other, 'commit', '-qam', 'Newer head');
    git(other, 'push', '-q', 'origin', SIDE_BRANCH);
    const head = git(other, 'rev-parse', 'HEAD');

    const remote = await roundRemote(chat.root, SIDE_BRANCH, null);
    expect(remote).toBe('upstream');
    expect(await syncWithPull(chat.root, remote, SIDE_BRANCH, head)).toBe('fast_forwarded');
    expect(git(chat.root, 'rev-parse', SIDE_BRANCH)).toBe(head);
  });

  it('ignores a tracked or saved name that is not a remote of the folder', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    git(chat.root, 'branch', SIDE_BRANCH);
    git(chat.root, 'config', `branch.${SIDE_BRANCH}.remote`, '.');
    expect(await roundRemote(chat.root, SIDE_BRANCH, null)).toBe('origin');
    expect(await roundRemote(chat.root, SIDE_BRANCH, 'elsewhere')).toBe('origin');
  });

  it('falls back to the remote Ship saved, then the folder’s own', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    git(chat.root, 'branch', SIDE_BRANCH);
    git(chat.root, 'remote', 'add', 'upstream', 'https://github.com/acme/widgets.git');
    expect(await roundRemote(chat.root, SIDE_BRANCH, 'upstream')).toBe('upstream');
    expect(await roundRemote(chat.root, SIDE_BRANCH, null)).toBe('origin');
  });
});

describe('cleaning up a round’s checkout', { timeout: 60_000 }, () => {
  it('keeps it while the pull request is open', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    await sweepNow();
    expect(await exists(roundFolder(chat.root, watch.id))).toBe(true);
  });

  it('removes it after the pull request is merged and keeps the branch', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    await t.db.query("UPDATE pr_watches SET pr_state = 'merged' WHERE id = $1", [watch.id]);

    await sweepNow();

    expect(await exists(roundFolder(chat.root, watch.id))).toBe(false);
    expect(await roundPlaceOf(t.db, watch.id)).toBeNull();
    expect(git(chat.root, 'branch', '--list', SIDE_BRANCH)).toContain(SIDE_BRANCH);
  });

  it('keeps a folder whose round is still running after its pull request is gone', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    await startRoundWith(t.db, watch, 'Round 1', { provider: 'fake' });
    await t.db.query('DELETE FROM pr_watches WHERE id = $1', [watch.id]);
    await sweepNow();
    expect(await exists(roundFolder(chat.root, watch.id))).toBe(true);
  });

  it('keeps the folder of a merged pull request while its round is still running', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    await startRoundWith(t.db, watch, 'Round 1', { provider: 'fake' });
    await t.db.query("UPDATE pr_watches SET pr_state = 'merged' WHERE id = $1", [watch.id]);
    await sweepNow();
    expect(await exists(roundFolder(chat.root, watch.id))).toBe(true);
    expect(await roundPlaceOf(t.db, watch.id)).not.toBeNull();
  });

  it('removes a folder whose pull request is no longer tracked', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    await t.db.query('DELETE FROM pr_watches WHERE id = $1', [watch.id]);
    await sweepNow();
    expect(await exists(roundFolder(chat.root, watch.id))).toBe(false);
  });
});

describe('a round folder with unfinished work', { timeout: 60_000 }, () => {
  it('is kept when its pull request is no longer tracked', async () => {
    const { chat, watch } = await pushedAndOpened();
    await placeRound(t.db, watch, noPrepare);
    const folder = roundFolder(chat.root, watch.id);
    await writeFile(path.join(folder, 'notes.txt'), 'unfinished\n');
    await t.db.query('DELETE FROM pr_watches WHERE id = $1', [watch.id]);
    await sweepNow();
    expect(await readFile(path.join(folder, 'notes.txt'), 'utf8')).toBe('unfinished\n');
  });
});

describe('replies by the chat’s own agent', { timeout: 60_000 }, () => {
  const request = (root: string, command = 'gh pr comment 7 --body "Fixed"') =>
    ({ command, cwd: root, roots: [{ path: root, ignore: [] }] }) as never;

  it('may go to every followed pull request of the chat in that repository', async () => {
    const { chat } = await pushedAndOpened();
    const own = await ownRepoFor(t.db, chat.runId, request(chat.root));
    expect(own).toMatchObject({
      slug: 'acme/widgets',
      pull: null,
      replyPulls: [7],
      followUp: 'on',
    });
  });

  it.each([
    'gh pr comment 7 --body-file reply.md',
    'gh pr comment 7 --repo acme/widgets --body-file reply.md',
    'gh api -X POST repos/acme/widgets/issues/7/comments -f body=Answered',
  ])('%s is a reply on its own pull request, never refused as publishing', async (command) => {
    const { chat } = await pushedAndOpened();
    const own = await ownRepoFor(t.db, chat.runId, request(chat.root, command));
    expect(onlyRepliesOnOwnPull(command, own)).toBe(true);
  });

  it('still refuses a comment on a pull request the chat does not own', async () => {
    const { chat } = await pushedAndOpened();
    const command = 'gh pr comment 31 --repo other/widgets --body done';
    const own = await ownRepoFor(t.db, chat.runId, request(chat.root, command));
    expect(onlyRepliesOnOwnPull(command, own)).toBe(false);
  });

  it('names the setting when follow-up is off', async () => {
    const { chat } = await pushedAndOpened();
    await updateProfile(t.db, t.workspaceId, { prFollowUp: false });
    const own = await ownRepoFor(t.db, chat.runId, request(chat.root));
    expect(own).toMatchObject({ replyPulls: [], followUp: 'off' });
  });
});
