import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ApprovalRequest } from '../src/approvals/decide.ts';
import { reviewStepCopies } from '../src/chat-files/research-copies.ts';
import type { GateAnswer } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { recommendedRulesText } from '../src/spark-rules/recommended.ts';
import { prepareAskRun } from '../src/workflow/do-run.ts';
import { commandRequest, recordingAppend } from './approval-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let temp: string;
let root: string;
let base: string;

beforeEach(async () => {
  t = await createTestDb();
  temp = await realpath(await mkdtemp(join(tmpdir(), 'spark-review-copies-')));
  root = join(temp, 'checkout');
  base = join(temp, 'research');
  await mkdir(root, { recursive: true });
});

afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
  await t.cleanup();
});

async function reviewGate(reviewRun = true) {
  const chat = await startChat(t, 'Review acme/widgets#1');
  const gate = prepareAskRun(
    {
      db: t.db,
      runStore: pgRunStore(t.db),
      runId: chat.runId,
      provider: 'claude',
      mode: 'default',
      append: recordingAppend().append,
      onTimeout: () => undefined,
      researchCopies: base,
    },
    { identity: { threadId: chat.conversationId }, workflowStep: true, reviewRun },
  );
  const own = join(reviewStepCopies(base), chat.runId, 'acme', 'lib');
  const other = join(reviewStepCopies(base), randomUUID(), 'acme', 'lib');
  await mkdir(own, { recursive: true });
  await mkdir(other, { recursive: true });
  const review = (request: ApprovalRequest) => gate.review(request, new AbortController().signal);
  return { gate, own, other, review };
}

function readTool(path: string, toolKind: 'read' | 'search'): ApprovalRequest {
  return {
    ...commandRequest(root, ''),
    kind: 'other',
    toolKind,
    title: `Read ${path}`,
    command: null,
    cwd: null,
    paths: [path],
  };
}

function allowed(answer: GateAnswer): boolean {
  return answer.outcome === 'selected' && answer.allowed;
}

describe("a review step reads its own research copy and nothing else's", () => {
  it('names only its own copy folder as readable', async () => {
    const { gate, own } = await reviewGate();
    expect(gate.readable).toEqual([join(own, '..', '..')]);
  });

  it('runs reads and cd in its own copy at once, by command and by the read tools', async () => {
    const { own, review } = await reviewGate();
    expect(allowed(await review(commandRequest(root, `grep -rn foo ${own}`)))).toBe(true);
    expect(allowed(await review(commandRequest(root, `rg -n foo ${own} | head`)))).toBe(true);
    expect(allowed(await review(commandRequest(root, `cd ${own} && git log -3`)))).toBe(true);
    expect(allowed(await review(readTool(join(own, 'src/a.ts'), 'read')))).toBe(true);
    expect(allowed(await review(readTool(own, 'search')))).toBe(true);
  });

  it("refuses reads in another step's copy", async () => {
    const { own, other, review } = await reviewGate();
    const command = await review(commandRequest(root, `grep -rn foo ${other}`));
    expect(allowed(command)).toBe(false);
    expect(command.note).toContain('reads outside');
    expect(allowed(await review(commandRequest(root, `cd ${other} && git log`)))).toBe(false);
    expect(allowed(await review(readTool(join(other, 'a.ts'), 'read')))).toBe(false);
    expect(allowed(await review(commandRequest(root, `grep -Rn foo ${own}`)))).toBe(false);
  });

  it('refuses writes in its own copy', async () => {
    const { own, review } = await reviewGate();
    expect(allowed(await review(commandRequest(root, `rm -rf ${own}/src`)))).toBe(false);
    expect(allowed(await review(commandRequest(root, `echo x > ${own}/a.txt`)))).toBe(false);
    expect(allowed(await review(commandRequest(root, `touch ${own}/a.txt`)))).toBe(false);
  });

  it('refuses what would ask, recording no waiting card', async () => {
    const saved = process.env.SPARK_RULES_FILE;
    process.env.SPARK_RULES_FILE = join(temp, 'settings.json');
    try {
      await writeFile(process.env.SPARK_RULES_FILE, recommendedRulesText());
      await writeFile(join(root, '.env'), 'TOKEN=x');
      const { review } = await reviewGate();
      const request = {
        ...readTool(join(root, '.env'), 'read'),
        roots: [{ path: root, ignore: ['.env'] }],
      };
      const answer = await review(request);
      expect(allowed(answer)).toBe(false);
      const pending = await t.db.query("SELECT 1 FROM approvals WHERE status = 'pending'");
      expect(pending.rows).toEqual([]);
    } finally {
      if (saved === undefined) delete process.env.SPARK_RULES_FILE;
      else process.env.SPARK_RULES_FILE = saved;
    }
  });

  it('gives a run that is not a review no readable copy folder', async () => {
    const { gate } = await reviewGate(false);
    expect(gate.readable).toBeUndefined();
  });
});
