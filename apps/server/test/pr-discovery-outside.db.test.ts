import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chatRepos } from '../src/pr-tracking/chat-repos.ts';
import { discoverChatPullRequests } from '../src/pr-tracking/discover.ts';
import { withFacts } from '../src/pr-tracking/status.ts';
import { withOwnHead } from '../src/pr-tracking/track.ts';
import { createTaskRecorder } from '../src/workflow/task-recorder.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { addPull, chatOnBranch, connectToken, gitHubDeps, tracked } from './pr-tracking-support.ts';
import { git, repoWithRemote, startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let base: string;
let stub: GitHubStub;
let secrets: SecretStore;

const FEATURE = 'feat-x';

beforeEach(async () => {
  t = await createTestDb();
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-pr-outside-')));
  stub = await startGitHubStub();
  secrets = memorySecretStore();
});

afterEach(async () => {
  await stub.close();
  await rm(base, { recursive: true, force: true });
  await t.cleanup();
});

async function cloneOfGadgets(): Promise<string> {
  const { root } = await repoWithRemote(path.join(base, 'tmp-clone'), 'gadgets');
  git(root, 'remote', 'set-url', 'origin', 'https://github.com/acme/gadgets.git');
  return root;
}

async function recordPush(
  chat: { conversationId: string; runId: string },
  command: string,
  cwd: string,
  exitCode = 0,
) {
  await t.db.query(
    `INSERT INTO run_commands (id, run_id, conversation_id, command, cwd, live, status, exit_code,
       output)
     VALUES ($1, $2, $3, $4, $5, false, 'completed', $6, '')`,
    [randomUUID(), chat.runId, chat.conversationId, command, cwd, exitCode],
  );
}

const summary = (pulls: Awaited<ReturnType<typeof tracked>>) =>
  pulls.map((pull) => ({
    repo: pull.repo,
    number: pull.number,
    branch: pull.branch,
    openedVia: pull.openedVia,
    outside: pull.outside,
    followUp: pull.followUp,
  }));

const OUTSIDE_PULL = {
  repo: 'gadgets',
  number: 4,
  branch: FEATURE,
  openedVia: 'discovery',
  outside: true,
  followUp: false,
};

describe('a pull request on a branch pushed from a folder outside the chat’s repos', () => {
  it('is found and tracked as outside, without follow-up', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    const clone = await cloneOfGadgets();
    await connectToken(t, secrets);
    await recordPush(chat, `git push origin ${FEATURE}`, clone);
    addPull(stub, 4, { repo: 'gadgets', head: FEATURE });
    addPull(stub, 5, { repo: 'gadgets', head: 'someone-else' });

    await discoverChatPullRequests(gitHubDeps(t, stub, secrets), chat.conversationId);

    const pulls = await tracked(t, chat.conversationId);
    expect(summary(pulls)).toEqual([OUTSIDE_PULL]);
    const facts = { draft: false, headSha: 'c'.repeat(40), head: FEATURE };
    const read = await withOwnHead(t.db, pulls[0]!, withFacts(pulls[0]!, facts as never));
    expect(read.followUp).toBe(false);
    const repos = await chatRepos(t.db, chat.conversationId);
    expect(repos.map((entry) => entry.repo.name)).toEqual(['widgets']);
  });

  it('is found for a chat with no project at all', async () => {
    const chat = await startChat(t, 'Fix the gadgets README upstream');
    const clone = await cloneOfGadgets();
    await connectToken(t, secrets);
    await recordPush(chat, `git push -u origin ${FEATURE}`, clone);
    addPull(stub, 4, { repo: 'gadgets', head: FEATURE });

    await discoverChatPullRequests(gitHubDeps(t, stub, secrets), chat.conversationId);

    expect(summary(await tracked(t, chat.conversationId))).toEqual([OUTSIDE_PULL]);
    expect(await chatRepos(t.db, chat.conversationId)).toEqual([]);
  });

  it('is found when the turn that pushed ends, and not after a turn that did not push', async () => {
    const chat = await startChat(t, 'Fix the gadgets README upstream');
    const clone = await cloneOfGadgets();
    await connectToken(t, secrets);
    addPull(stub, 4, { repo: 'gadgets', head: FEATURE });
    const {
      secrets: saved,
      runCommand,
      locateGh,
      fetch: fetchFn,
      apiUrl,
    } = gitHubDeps(t, stub, secrets);
    const access = { secrets: saved, runCommand, locateGh, fetch: fetchFn, apiUrl };
    const turnEnds = (github?: typeof access) =>
      createTaskRecorder(t.db, chat.runId, 'Fix it', async () => null, { github }).finished();

    await recordPush(chat, `git push origin ${FEATURE}`, clone, 1);
    await turnEnds(access);
    expect(await tracked(t, chat.conversationId)).toEqual([]);

    await recordPush(chat, `git push origin ${FEATURE}`, clone);
    await turnEnds();
    expect(await tracked(t, chat.conversationId)).toEqual([]);

    await turnEnds(access);
    expect(summary(await tracked(t, chat.conversationId))).toEqual([OUTSIDE_PULL]);
  });
});
