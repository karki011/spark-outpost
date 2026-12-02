import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackgroundPullWatch } from '../src/agents/acp/background-pulls.ts';
import { createSubagentRouter } from '../src/agents/acp/subagent-stream.ts';
import { discoverChatPullRequests } from '../src/pr-tracking/discover.ts';
import { pushedBranches } from '../src/pr-tracking/pushed-branches.ts';
import { withFacts } from '../src/pr-tracking/status.ts';
import { trackChatPull, withOwnHead } from '../src/pr-tracking/track.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { createTaskRecorder } from '../src/workflow/task-recorder.ts';
import {
  addPull,
  CHAT_BRANCH,
  chatOnBranch,
  connectToken,
  gitHubDeps,
  tracked,
  type TrackedChat,
} from './pr-tracking-support.ts';
import { git, startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let base: string;
let stub: GitHubStub;
let secrets: SecretStore;

const WIDGETS_7 = 'https://github.com/acme/widgets/pull/7';
const WIDGETS_8 = 'https://github.com/acme/widgets/pull/8';
const SIDE_BRANCH = 'CP-52583-projects-rename';

beforeEach(async () => {
  t = await createTestDb();
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-agent-pull-heads-')));
  stub = await startGitHubStub();
  secrets = memorySecretStore();
});

afterEach(async () => {
  await stub.close();
  await rm(base, { recursive: true, force: true });
  await t.cleanup();
});

const access = () => {
  const deps = gitHubDeps(t, stub, secrets);
  return {
    secrets: deps.secrets,
    runCommand: deps.runCommand,
    locateGh: deps.locateGh,
    fetch: deps.fetch,
    apiUrl: deps.apiUrl,
  };
};

function recorder(runId: string, github = false) {
  return createTaskRecorder(t.db, runId, 'Open the PRs', async () => null, {
    ...(github ? { github: access() } : {}),
  });
}

async function linkFromAgent(chat: { runId: string }, url: string, head?: string) {
  const recording = recorder(chat.runId, true);
  await recording.observe({ kind: 'step_started', name: 'gh pr create', tool: true });
  await recording.observe({
    kind: 'link',
    url,
    title: url,
    source: 'tool_output',
    ...(head ? { head } : {}),
  });
  return recording;
}

async function backgroundedOutputs(output: string) {
  const route = createSubagentRouter();
  const file = path.join(base, 'tasks', 'b7x2.output');
  const watch = createBackgroundPullWatch(async (read) => (read === file ? output : null));
  const updates: Record<string, unknown>[] = [
    {
      sessionUpdate: 'tool_call',
      toolCallId: 'call-pr',
      title: 'Terminal',
      status: 'pending',
      rawInput: { command: 'git push -u origin HEAD && gh pr create --fill' },
    },
    {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-pr',
      status: 'completed',
      content: [
        {
          type: 'content',
          content: { type: 'text', text: `Output is being written to: ${file}` },
        },
      ],
      _meta: { claudeCode: { toolResponse: { backgroundTaskId: 'b7x2' } } },
    },
    { sessionUpdate: 'async_task_state_update', asyncTaskId: 'b7x2', state: 'completed' },
  ];
  const outputs = [];
  for (const update of updates) {
    const routed = route({ method: 'session/update', params: { sessionId: 'root', update } }) as {
      params: { update: SessionUpdate };
    } | null;
    if (routed) outputs.push(...(await watch.see(routed.params.update)));
  }
  return outputs;
}

async function recordPush(chat: TrackedChat, command: string, output = '', cwd = chat.root) {
  await t.db.query(
    `INSERT INTO run_commands (id, run_id, conversation_id, command, cwd, live, status, exit_code,
       output)
     VALUES ($1, $2, $3, $4, $5, false, 'completed', 0, $6)`,
    [randomUUID(), chat.runId, chat.conversationId, command, cwd, output],
  );
}

describe('a pull request a backgrounded gh pr create opened', () => {
  it('is tracked as the agent’s once the task output arrives', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    const recording = recorder(chat.runId);
    await recording.observe({ kind: 'step_started', name: 'Terminal', tool: true });
    for (const output of await backgroundedOutputs(`Creating…\n${WIDGETS_7}\n${WIDGETS_8}\n`)) {
      await recording.observe(output);
    }
    const pulls = await tracked(t, chat.conversationId);
    expect(pulls.map((pull) => [pull.number, pull.openedVia])).toEqual([
      [7, 'agent'],
      [8, 'agent'],
    ]);
  });

  it('is tracked even when the reply mentioned it first', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    const recording = recorder(chat.runId);
    await recording.observe({ kind: 'step_started', name: 'Terminal', tool: true });
    await recording.replied(`I opened ${WIDGETS_7}.`);
    expect(await tracked(t, chat.conversationId)).toEqual([]);
    for (const output of await backgroundedOutputs(`${WIDGETS_7}\n`)) {
      await recording.observe(output);
    }
    expect(await tracked(t, chat.conversationId)).toMatchObject([
      { number: 7, openedVia: 'agent' },
    ]);
  });

  it('never takes a pull request another chat tracks', async () => {
    const sub = await startChat(t, 'Rename the projects page');
    await linkFromAgent(sub, WIDGETS_7);
    const chat = await chatOnBranch(t, base, 'widgets');
    await linkFromAgent(chat, WIDGETS_7);
    expect(await tracked(t, chat.conversationId)).toEqual([]);
    expect(await tracked(t, sub.conversationId)).toMatchObject([{ number: 7 }]);
  });
});

describe('the head of a pull request the agent opened', () => {
  it('is the --head the command named, followed up while it is checked out here', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    git(chat.root, 'checkout', '-qb', SIDE_BRANCH);
    await linkFromAgent(chat, WIDGETS_7, SIDE_BRANCH);
    expect(await tracked(t, chat.conversationId)).toMatchObject([
      { number: 7, branch: SIDE_BRANCH, followUp: true },
    ]);
  });

  it('is read from GitHub, and not followed up when the chat does not have it', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await connectToken(t, secrets);
    addPull(stub, 7, { head: SIDE_BRANCH, title: 'Rename projects' });
    await linkFromAgent(chat, WIDGETS_7);
    expect(await tracked(t, chat.conversationId)).toMatchObject([
      { number: 7, branch: SIDE_BRANCH, followUp: false, title: 'Rename projects' },
    ]);
  });

  it('is read from GitHub, and followed up when it is the chat’s own branch', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await connectToken(t, secrets);
    addPull(stub, 7, { head: CHAT_BRANCH });
    await linkFromAgent(chat, WIDGETS_7);
    expect(await tracked(t, chat.conversationId)).toMatchObject([
      { number: 7, branch: CHAT_BRANCH, followUp: true },
    ]);
  });
});

describe('a head Spark could not read', () => {
  it('never replaces the head a pull request already has with a guess', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await linkFromAgent(chat, WIDGETS_7, SIDE_BRANCH);
    await linkFromAgent(chat, WIDGETS_7);
    expect(await tracked(t, chat.conversationId)).toMatchObject([
      { number: 7, branch: SIDE_BRANCH, followUp: false },
    ]);
  });

  it('still falls back to the chat’s own branch for a terminal sighting', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await trackChatPull(t.db, {
      conversationId: chat.conversationId,
      url: WIDGETS_7,
      via: 'terminal',
      by: 'terminal',
      runId: null,
      taskId: null,
      head: null,
    });
    expect(await tracked(t, chat.conversationId)).toMatchObject([
      { number: 7, branch: CHAT_BRANCH, openedVia: 'terminal' },
    ]);
  });
});

describe('branches the chat’s agent pushed', () => {
  it('are searched for open pull requests, found without follow-up', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    await connectToken(t, secrets);
    await recordPush(chat, `git push -u origin ${SIDE_BRANCH}`);
    await recordPush(
      chat,
      'git push -u origin HEAD',
      ` * [new branch]      HEAD -> CP-52591-ai-consumption-tile\n`,
    );
    addPull(stub, 7, { head: SIDE_BRANCH });
    addPull(stub, 8, { head: 'CP-52591-ai-consumption-tile' });
    addPull(stub, 9, { head: 'someone-else' });

    await discoverChatPullRequests(gitHubDeps(t, stub, secrets), chat.conversationId);

    const pulls = await tracked(t, chat.conversationId);
    expect(pulls.map((pull) => [pull.number, pull.branch, pull.openedVia, pull.followUp])).toEqual([
      [7, SIDE_BRANCH, 'discovery', false],
      [8, 'CP-52591-ai-consumption-tile', 'discovery', false],
    ]);
    const facts = { draft: false, headSha: 'b'.repeat(40), head: SIDE_BRANCH };
    const read = await withOwnHead(t.db, pulls[0]!, withFacts(pulls[0]!, facts as never));
    expect(read.followUp).toBe(false);
  });

  it('keeps the same branch name pushed from two folders apart', async () => {
    const chat = await chatOnBranch(t, base, 'widgets');
    const other = path.join(base, 'gadgets');
    await recordPush(chat, `git push origin ${SIDE_BRANCH}`, '', other);
    await recordPush(chat, `git push origin ${SIDE_BRANCH}`);
    const found = await pushedBranches(t.db, chat.conversationId);
    expect(found.map((branch) => branch.cwd).sort()).toEqual([chat.root, other].sort());
    expect(found.every((branch) => branch.name === SIDE_BRANCH)).toBe(true);
  });

  it('never moves a pull request another chat tracks', async () => {
    const sub = await startChat(t, 'Rename the projects page');
    await linkFromAgent(sub, WIDGETS_7);
    const chat = await chatOnBranch(t, base, 'widgets');
    await connectToken(t, secrets);
    await recordPush(chat, `git push origin ${SIDE_BRANCH}`);
    addPull(stub, 7, { head: SIDE_BRANCH });
    await discoverChatPullRequests(gitHubDeps(t, stub, secrets), chat.conversationId);
    expect(await tracked(t, chat.conversationId)).toEqual([]);
  });
});
