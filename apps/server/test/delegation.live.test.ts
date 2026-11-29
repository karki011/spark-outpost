import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modeForLegacy } from '@spark-outpost/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decideApproval } from '../src/persistence/approvals.ts';
import { saveCapabilities } from '../src/persistence/chat-settings.ts';
import { getConversationDetail, sendUserMessage } from '../src/persistence/conversations.ts';
import { getRun, requestCancel } from '../src/persistence/runs.ts';
import { saveConnection } from '../src/persistence/setup.ts';
import { startSparkMcpHost } from '../src/spark-mcp/host.ts';
import { createProviders } from '../src/workflow/providers.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { linkedConversation } from './approval-support.ts';
import { toolDeps } from './spark-mcp-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const REPORT = process.env.SPARK_LIVE_REPORT ?? '';
const TURN_MS = 15 * 60 * 1000;
const TASK =
  'Add a discount(total, percent) function to cart.js that rejects a percent outside 0 to 100, add cart.test.js with node:test covering it, and add a README.md section that documents it. Run the tests.';

let t: TestDb;
let worker: Worker;
let host: Awaited<ReturnType<typeof startSparkMcpHost>>;

beforeAll(async () => {
  t = await createTestDb();
  await saveConnection(t.db, t.workspaceId, 'claude', {
    method: 'cli',
    detail: 'live',
    summary: '',
    models: [],
  });
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'claude',
    models: [
      { id: 'opus', label: 'Opus 5.5', description: null },
      { id: 'sonnet', label: 'Sonnet 5.5', description: null },
      { id: 'haiku', label: 'Haiku 5.5', description: null },
    ],
    efforts: [{ id: 'medium', label: 'Medium', description: null }],
    defaultModel: 'opus',
  });
  host = await startSparkMcpHost(toolDeps(t));
  worker = startWorker({
    db: t.db,
    providers: createProviders('acp', undefined, undefined, host),
    leaseSeconds: 60,
    pollMs: 100,
    approvalPollMs: 200,
  });
});

afterAll(async () => {
  await worker.stop();
  await host.close();
  await t.cleanup();
});

function repo(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'spark-delegation-')));
  writeFileSync(
    join(folder, 'cart.js'),
    'export const total = (items) => items.reduce((sum, item) => sum + item.price, 0);\n',
  );
  writeFileSync(join(folder, 'package.json'), '{ "type": "module" }\n');
  execFileSync('git', ['init', '-q'], { cwd: folder });
  execFileSync('git', ['add', '.'], { cwd: folder });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'base'], {
    cwd: folder,
  });
  return folder;
}

async function allowWaitingCards(conversationId: string): Promise<void> {
  const detail = await getConversationDetail(t.db, conversationId);
  for (const approval of (detail?.approvals ?? []).filter((card) => card.status === 'pending')) {
    const allow = approval.options.find((option) => option.kind.startsWith('allow'));
    await decideApproval(t.db, t.workspaceId, approval.id, {
      optionId: allow?.optionId ?? approval.options[0]!.optionId,
      scope: 'once',
    }).catch(() => undefined);
  }
}

describe('a real Claude lead delegating a small job', () => {
  it('finishes the job and records what it delegated', { timeout: TURN_MS + 60_000 }, async () => {
    const folder = repo();
    const { conversationId } = await linkedConversation(t, folder);
    const sent = await sendUserMessage(
      t.db,
      conversationId,
      { id: randomUUID(), content: TASK },
      {
        provider: 'claude',
        model: 'opus',
        permission: 'do',
        agentMode: modeForLegacy('claude', 'do', 'hands-off'),
        level: 'hands-off',
      },
    );
    const until = Date.now() + TURN_MS;
    let status: string | null = 'timeout';
    while (Date.now() < until) {
      await allowWaitingCards(conversationId);
      const run = await getRun(t.db, sent.run.id);
      if (run?.finishedAt) {
        status = run.status;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (status === 'timeout') await requestCancel(t.db, sent.run.id);
    const detail = await getConversationDetail(t.db, conversationId);
    const report = {
      status,
      folder,
      subagents: detail?.subagents ?? {},
      messages: (detail?.messages ?? []).map(({ role, content }) => ({ role, content })),
      files: execFileSync('git', ['status', '--short'], { cwd: folder }).toString(),
    };
    if (REPORT)
      writeFileSync(join(REPORT, 'delegation-live.json'), JSON.stringify(report, null, 1));
    expect(status).toBe('succeeded');
  });
});
