import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;

function request(command: string): ApprovalRequest {
  return {
    toolCallId: 't1',
    rpcId: null,
    kind: 'execute',
    toolKind: 'execute',
    title: 'run',
    command,
    cwd: ROOT,
    paths: [],
    diffs: [],
    options: [],
    roots: [{ path: ROOT, ignore: [] }],
    home: '/Users/me',
  };
}

async function decided(posture: ModePosture, command: string, outsideWriteGrant = false) {
  return decide(posture, request(command), NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: await parseShell(command),
    browserData: null,
    sparkRules: { rules: NO_SPARK_RULES, once: [] },
    outsideWriteGrant,
  });
}

describe('a delete after a write, in one stretch of text Spark cannot read', () => {
  it.each([
    "echo 'touch a $(rm /etc/x)' | sh",
    "echo 'cp a b; touch c `rm -rf /etc/x`' | sh",
    'echo "tee out rm /etc/x" | sh',
  ])('asks as a delete, also once outside writes are allowed: %s', async (command) => {
    const asked = {
      verdict: 'ask',
      reason: 'This deletes /etc/x, which is outside the camp folders',
    };
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(asked);
    expect(await decided('full_access', command, true)).toEqual(asked);
  });
});

describe('a folder that mv moves things into, in text Spark cannot read', () => {
  it.each([
    'echo "mv -t /work/app /tmp/a" | sh',
    'echo "mv -t/work/app /tmp/a" | sh',
    'echo "mv --target-directory=/work/app /tmp/a" | sh',
    'echo "mv /tmp/a /work/app" | sh',
  ])('is not read as the camp folder moved away: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, command)).toEqual({ verdict: 'allow', by: 'level' });
    }
  });

  it.each(['echo "mv -t /tmp/old /work/app" | sh', 'echo "mv /work/app /tmp/old" | sh'])(
    'still asks when the camp folder is what moves: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, command)).toMatchObject({
          verdict: 'ask',
          reason: 'This changes /work/app, which is outside the camp folders',
        });
      }
    },
  );
});
