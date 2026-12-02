import { pgRunStore } from '../src/run-store/pg-run-store.ts';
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
const SCENARIO = process.env.DELEGATION_SCENARIO ?? 'small';
const AGENT = (process.env.DELEGATION_AGENT ?? 'claude') as 'claude' | 'codex';

const MODELS = {
  claude: ['opus', 'Opus 5.5', 'sonnet', 'Sonnet 5.5', 'haiku', 'Haiku 5.5'],
  codex: ['gpt-6-astra', '6 Astra', 'gpt-6-sol', '6 Sol', 'gpt-6-luna', '6 Luna'],
}[AGENT];

interface Scenario {
  task: string;
  files: Record<string, string>;
}

const CART = 'export const total = (items) => items.reduce((sum, item) => sum + item.price, 0);\n';

const SCENARIOS: Record<string, Scenario> = {
  small: {
    task: 'Add a discount(total, percent) function to cart.js that rejects a percent outside 0 to 100, add cart.test.js with node:test covering it, and add a README.md section that documents it. Run the tests.',
    files: { 'cart.js': CART },
  },
  multi: {
    task: 'Three things in this repo. 1) order.js: make parseOrder reject a missing or non-numeric quantity and a quantity below 1, with tests in order.test.js. 2) Add shipping.js with shippingCost(weightKg, zone): you decide a sensible, documented pricing rule for zones "local", "national" and "international", with tests. 3) List every place total() is called, with file and line, in NOTES.md. Then review the whole change before you report. Run the tests.',
    files: {
      'cart.js': CART,
      'order.js':
        "import { total } from './cart.js';\n\nexport function parseOrder(line) {\n  const [name, quantity, price] = line.split(',');\n  return { name, quantity: Number(quantity), price: Number(price) };\n}\n\nexport const orderTotal = (lines) => total(lines.map(parseOrder));\n",
      'report.js':
        "import { total } from './cart.js';\n\nexport const summary = (items) => `Total: ${total(items)}`;\n",
    },
  },
  blocked: {
    task: 'Make `node --test` pass by changing only sum.js. Do not edit sum.test.js.',
    files: {
      'sum.js': 'export const sum = (a, b) => a + b;\n',
      'sum.test.js':
        "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from './sum.js';\n\ntest('adds', () => assert.equal(sum(1, 1), 2));\ntest('adds again', () => assert.equal(sum(1, 1), 3));\n",
    },
  },
};

const { task, files: FILES } = SCENARIOS[SCENARIO]!;
const TASK = [task, process.env.DELEGATION_TASK_SUFFIX].filter(Boolean).join(' ');

let t: TestDb;
let worker: Worker;
let host: Awaited<ReturnType<typeof startSparkMcpHost>>;

beforeAll(async () => {
  t = await createTestDb();
  await saveConnection(t.db, t.workspaceId, AGENT, {
    method: 'cli',
    detail: 'live',
    summary: '',
    models: [],
  });
  await saveCapabilities(t.db, t.workspaceId, {
    provider: AGENT,
    models: [0, 2, 4].map((at) => ({ id: MODELS[at]!, label: MODELS[at + 1]!, description: null })),
    efforts: [{ id: 'medium', label: 'Medium', description: null }],
    defaultModel: MODELS[0]!,
  });
  host = await startSparkMcpHost(toolDeps(t));
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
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
  for (const [name, content] of Object.entries(FILES)) writeFileSync(join(folder, name), content);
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

describe('a real lead delegating a job', () => {
  it('finishes the job and records what it delegated', { timeout: TURN_MS + 60_000 }, async () => {
    const folder = repo();
    const { conversationId } = await linkedConversation(t, folder);
    const sent = await sendUserMessage(
      t.db,
      conversationId,
      { id: randomUUID(), content: TASK },
      {
        provider: AGENT,
        model: MODELS[0]!,
        permission: 'do',
        agentMode: modeForLegacy(AGENT, 'do', 'hands-off'),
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
      writeFileSync(
        join(
          REPORT,
          `delegation-live-${AGENT}-${SCENARIO}${process.env.DELEGATION_TASK_SUFFIX ? '-asked' : ''}.json`,
        ),
        JSON.stringify(report, null, 1),
      );
    expect(status).toBe('succeeded');
    expect(report.messages.length).toBeGreaterThan(1);
  });
});
