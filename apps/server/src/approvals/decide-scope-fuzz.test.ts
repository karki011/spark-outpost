import { describe, expect, it } from 'vitest';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { scopeFuzz } from './scope-fuzz.ts';
import { parseShell } from './shell-parse.ts';

const NO_FILES = { glob: () => [], walk: () => [], script: () => null };

function request(command: string): ApprovalRequest {
  return {
    toolCallId: 't1',
    rpcId: null,
    kind: 'execute',
    toolKind: 'execute',
    title: 'run',
    command,
    cwd: '/work/app',
    paths: [],
    diffs: [],
    options: [],
    roots: [{ path: '/work/app', ignore: [] }],
    home: '/Users/me',
  };
}

describe('a directory change and a delete, write or move, carried by every shell form', () => {
  it('asks in Full access whenever the target may be outside the camp folder', async () => {
    const cases = scopeFuzz(1);
    const allowed: string[] = [];
    for (const { command, mustAsk } of cases) {
      if (!mustAsk) continue;
      const decision = decide('full_access', request(command), NO_RUN_RULES, [], {
        files: NO_FILES,
        shell: await parseShell(command),
        browserData: null,
        sparkRules: { rules: NO_SPARK_RULES, once: [] },
      });
      if (decision.verdict === 'allow') allowed.push(command);
    }
    expect(cases.length).toBeGreaterThan(6000);
    expect(allowed).toEqual([]);
  }, 30_000);
});
