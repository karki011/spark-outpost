import { describe, expect, it } from 'vitest';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;

function request(command: string, root: string, cwd: string): ApprovalRequest {
  return {
    toolCallId: 't1',
    rpcId: null,
    kind: 'execute',
    toolKind: 'execute',
    title: 'run',
    command,
    cwd,
    paths: [],
    diffs: [],
    options: [],
    roots: [{ path: root, ignore: [] }],
    home: '/Users/me',
  };
}

async function decided(posture: (typeof POSTURES)[number], asked: ApprovalRequest) {
  return decide(posture, asked, NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: await parseShell(asked.command ?? ''),
    browserData: null,
    sparkRules: { rules: NO_SPARK_RULES, once: [] },
  });
}

describe('a name that starts with a dash, after --', () => {
  it.each(['cd .. && mv -- -t /work/kept', 'cd ..; echo "mv -- -t /work/kept" | sh'])(
    'is a move source, so moving the camp folder away asks: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command, '/work/-t', '/work/-t'))).toMatchObject({
          verdict: 'ask',
          reason: expect.stringContaining('/work/-t'),
        });
      }
    },
  );

  it.each([
    ['rm -- -rf', '/etc/-rf'],
    ['rm -- -x', '/etc/-x'],
    ['rm -f -- -x y', '/etc/-x'],
    ['echo "rm -- -x" | sh', '/etc/-x'],
  ])('is deleted: cd /etc; %s', async (command, target) => {
    for (const posture of POSTURES) {
      const asked = request(`cd /etc; ${command}`, '/work/app', '/work/app');
      expect(await decided(posture, asked)).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining(target),
      });
    }
  });

  it.each([
    ['touch -- -a', '/etc/-a'],
    ['cp a -- -b', '/etc/-b'],
    ['ln -s a -- -l', '/etc/-l'],
    ['echo "touch -- -a" | sh', '/etc/-a'],
  ])('is written: cd /etc; %s', async (command, target) => {
    const asked = request(`cd /etc; ${command}`, '/work/app', '/work/app');
    const decision = decide('full_access', asked, NO_RUN_RULES, [], {
      files: NO_FILES,
      shell: await parseShell(asked.command ?? ''),
      browserData: null,
      sparkRules: { rules: NO_SPARK_RULES, once: [] },
    });
    expect(decision).toMatchObject({ verdict: 'ask', reason: expect.stringContaining(target) });
  });
});
