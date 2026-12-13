import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Worker } from '../src/workflow/worker.ts';
import { chatOnItsBranch, promptsOf, shipAccessTo } from './publish-step-support.ts';
import { startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { driveToEnd, sendMessage } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

const BUILD = 'The divider shows the wrong day after midnight. Fix it. #build';

let t: TestDb;
let base: string;
let stub: GitHubStub;
let worker: Worker;

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-publish-model-')));
  process.env.FAKE_GH_NODE = process.execPath;
  process.env.FAKE_GH_STATE = path.join(base, 'gh-state');
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb();
  stub = await startGitHubStub();
  process.env.FAKE_GH_API = stub.url;
  await writeFile(path.join(base, 'gh-state'), 'octo-cli');
  await connectAgents(t);
  worker = startTurnWorker(t, {
    shipAccess: shipAccessTo(stub.url),
    sessions: path.join(base, 'sessions'),
    agentEnv: {
      FAKE_ACP_REJECT_MODELS: JSON.stringify(['sonnet']),
      FAKE_ACP_REJECT_STYLE: 'claude',
    },
  });
});

afterEach(async () => {
  await worker.stop();
  await stub.close();
  await t.cleanup();
});

async function switchNotes(runId: string): Promise<string[]> {
  const { rows } = await t.db.query<{ name: string }>(
    `SELECT payload->>'stepName' AS name FROM run_events
     WHERE run_id = $1 AND type = 'STEP_STARTED' AND payload->>'stepName' LIKE '%isn''t usable%'`,
    [runId],
  );
  return rows.map((row) => row.name);
}

describe('the publish prompt after a model switch', { timeout: 120_000 }, () => {
  it('runs on the model the turn switched to and records it, never the rejected one', async () => {
    const chat = await chatOnItsBranch(t, base, 'widgets', 'full-auto');
    const runId = await sendMessage(t, chat.conversationId, BUILD, {
      permission: 'do',
      level: 'full-auto',
      model: 'sonnet',
    });
    const { run } = await driveToEnd(t, chat.conversationId, runId);

    expect(run.status).toBe('succeeded');
    expect(await promptsOf(t, runId)).toBeGreaterThanOrEqual(2);
    expect(await switchNotes(runId)).toHaveLength(1);
    const { rows } = await t.db.query<{ used_model: string | null }>(
      'SELECT used_model FROM runs WHERE id = $1',
      [runId],
    );
    expect(rows[0]!.used_model).not.toBe('sonnet');
  });
});
