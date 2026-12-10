import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCommandTracker } from '../src/agents/acp/command-output.ts';
import { createSubagentCommandTracker } from '../src/agents/acp/subagent-commands.ts';
import { createSubagentRouter, subagentMark } from '../src/agents/acp/subagent-stream.ts';
import { listCommands } from '../src/persistence/run-commands.ts';
import { pushedBranches } from '../src/pr-tracking/pushed-branches.ts';
import { pgCommandSteps } from '../src/run-store/pg-run-store.ts';
import { createCommandRecorder } from '../src/workflow/command-recorder.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

const ROOT = '/work/widgets';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

function turn(runId: string) {
  const route = createSubagentRouter();
  const main = createCommandTracker(false);
  const subagents = createSubagentCommandTracker(false);
  const recorder = createCommandRecorder({
    steps: pgCommandSteps(t.db),
    runId,
    append: async () => 1,
    secretValues: [],
    projectRoots: [ROOT],
    replySoFar: () => ({ shown: '', held: 0 }),
  });
  const send = async (sessionId: string, update: Record<string, unknown>) => {
    const routed = route({ method: 'session/update', params: { sessionId, update } }) as {
      params: { update: SessionUpdate };
    } | null;
    if (!routed) return;
    const seen = routed.params.update;
    const tracker = subagentMark(seen) ? subagents : main;
    for (const output of tracker.see(seen)) {
      await recorder.observe(output);
    }
  };
  return { send, recorder };
}

const runs = (toolCallId: string, command: string) => ({
  sessionUpdate: 'tool_call',
  toolCallId,
  title: 'Terminal',
  kind: 'execute',
  status: 'pending',
  rawInput: { command, cwd: ROOT },
});

const finishes = (toolCallId: string, stdout: string) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId,
  status: 'completed',
  rawOutput: { stdout, exit_code: 0 },
});

describe("a sub-agent's git push", () => {
  it('counts as the chat’s push without showing in the chat’s command list', async () => {
    const chat = await startChat(t, 'Ship the widgets');
    const { send, recorder } = turn(chat.runId);
    await send('root', {
      sessionUpdate: 'subagent_spawned',
      subagentSessionId: 'child',
      name: 'worker',
      task: 'push it',
    });
    await send('child', runs('t1', 'git push origin feat-x'));
    await send('root', runs('t1', 'git status'));
    await send('child', finishes('t1', ' * [new branch]      feat-x -> feat-x\n'));
    await send('root', finishes('t1', 'clean'));
    await recorder.close();

    expect(await pushedBranches(t.db, chat.conversationId)).toEqual([
      { name: 'feat-x', cwd: ROOT },
    ]);
    const shown = await listCommands(t.db, chat.conversationId);
    expect(shown.map((command) => command.command)).toEqual(['git status']);
  });
});
