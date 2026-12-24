import { saveBeforeDiscard, restoreDiscard } from '../src/projects/discard-recovery.ts';
import { mkdtemp, readFile, realpath, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { shownApprovalsForConversation } from '../src/persistence/approvals.ts';
import { restoreSavedWork } from '../src/persistence/discard-recovery.ts';
import { git, HARNESS_AUTHOR } from '../src/projects/snapshot.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { createApprovalGate } from '../src/workflow/approval-gate.ts';
import { ApprovalWaiters } from '../src/workflow/approval-waiters.ts';
import { commandRequest, doRun, recordingAppend } from './approval-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let root: string;
let chat: string;

beforeEach(async () => {
  t = await createTestDb();
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-guard-')));
  root = join(scratch, 'main checkout');
  chat = join(scratch, 'chat');
  await mkdir(root);
  await git(root, ['init', '-q']);
  await writeFile(join(root, 'app'), 'base');
  await writeFile(join(root, '.gitignore'), 'node_modules/\n');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-qm', 'base'], HARNESS_AUTHOR);
  await git(root, ['worktree', 'add', '--detach', chat]);
  await writeFile(join(root, 'app'), 'edited');
  await writeFile(join(root, 'notes'), 'untracked');
  await mkdir(join(root, 'node_modules'));
  await writeFile(join(root, 'node_modules', 'dep'), 'ignored');
});
afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

describe('another checkout in Bypass', () => {
  it.each(['cd', '-C'])(
    'offers one durable restore line before %s clean and restore',
    async (style) => {
      const run = await doRun(t, chat);
      const { append } = recordingAppend();
      const gate = createApprovalGate({
        runId: run.runId,
        runStore: pgRunStore(t.db),
        provider: 'claude',
        mode: 'bypassPermissions',
        onTimeout: () => undefined,
        backup: async () => undefined,
        waiters: new ApprovalWaiters(),
        append,
        timeoutMs: 500,
      });
      const command =
        style === 'cd'
          ? 'cd "' + root + '" && git clean -fd && git restore .'
          : 'git -C "' + root + '" clean -fd && git -C "' + root + '" restore .';
      const answer = await gate.review(commandRequest(chat, command), new AbortController().signal);
      expect(answer).toMatchObject({ allowed: true, quiet: true });
      const [card] = await shownApprovalsForConversation(t.db, run.conversationId);
      expect(card?.payload.recovery?.root).toBe(root);
      const list = await git(root, [
        'ls-tree',
        '-r',
        '--name-only',
        card!.payload.recovery!.commit,
      ]);
      expect(list).toContain('notes');
      expect(list).not.toContain('node_modules');
      await git(root, ['clean', '-fd']);
      await git(root, ['restore', '.']);
      await expect(restoreSavedWork(t.db, t.workspaceId, card!.id)).rejects.toThrow('finish');
      await t.db.query("UPDATE runs SET status='succeeded' WHERE id=$1", [run.runId]);
      await writeFile(join(root, 'new'), 'later');
      expect(
        (await restoreSavedWork(t.db, t.workspaceId, card!.id)).payload.recovery?.restored,
      ).toBe(true);
      expect(await readFile(join(root, 'app'), 'utf8')).toBe('edited');
      expect(await readFile(join(root, 'notes'), 'utf8')).toBe('untracked');
      expect(await readFile(join(root, 'new'), 'utf8')).toBe('later');
    },
  );
});

it('restores literal paths, staged and unstaged edits separately', async () => {
  await git(root, ['add', 'app']);
  await writeFile(join(root, 'app'), 'unstaged');
  await writeFile(join(root, 'file[ab]'), 'literal');
  const [saved] = await saveBeforeDiscard(
    commandRequest(chat, 'git -C "' + root + '" reset --hard'),
  );
  await git(root, ['reset', '--hard']);
  await git(root, ['clean', '-fd']);
  await writeFile(join(root, 'filea'), 'later');
  await restoreDiscard(saved!);
  expect(await readFile(join(root, 'file[ab]'), 'utf8')).toBe('literal');
  expect(await readFile(join(root, 'filea'), 'utf8')).toBe('later');
  expect(await readFile(join(root, 'app'), 'utf8')).toBe('unstaged');
  expect(await git(root, ['show', ':app'])).toBe('edited');
});
it('rejects conflicting changes before writing', async () => {
  const [saved] = await saveBeforeDiscard(
    commandRequest(chat, 'git -C "' + root + '" checkout -- app'),
  );
  await git(root, ['checkout', '--', 'app']);
  await writeFile(join(root, 'app'), 'later');
  await expect(restoreDiscard(saved!)).rejects.toThrow('New changes');
  expect(await readFile(join(root, 'app'), 'utf8')).toBe('later');
});
it('restores the selected stash once', async () => {
  await git(root, ['stash', 'push', '-u'], HARNESS_AUTHOR);
  const before = await git(root, ['rev-parse', 'stash']);
  const [saved] = await saveBeforeDiscard(commandRequest(chat, 'git -C "' + root + '" stash drop'));
  await git(root, ['stash', 'drop']);
  await restoreDiscard(saved!);
  await restoreDiscard(saved!);
  expect(await git(root, ['stash', 'list', '--format=%H'])).toBe(before);
});
