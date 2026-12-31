import { describe, expect, it } from 'vitest';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const SUB = '/work/app/sub';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;
const FOLLOWS_MODE = { verdict: 'allow', by: 'level' };
const DENIES_SECRET_EDITS = {
  ...NO_SPARK_RULES,
  user: { ...NO_RULE_LISTS, deny: ['SecretFile(edit)'] },
};
const COUNTS = [13, 14, 15, 16, 17];
const PLACES = COUNTS.flatMap((count) => [ROOT, SUB].map((cwd) => [count, cwd] as const));

function request(command: string, cwd = ROOT, ignore: string[] = []): ApprovalRequest {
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
    roots: [{ path: ROOT, ignore }],
    home: '/Users/me',
  };
}

async function decided(
  posture: (typeof POSTURES)[number],
  asked: ApprovalRequest,
  rules = NO_SPARK_RULES,
) {
  return decide(posture, asked, NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: await parseShell(asked.command ?? ''),
    browserData: null,
    sparkRules: { rules, once: [] },
  });
}

function visits(count: number): string {
  return Array.from({ length: count }, (_unused, index) => `cd /work/app/d${index}; `).join('');
}

describe('more directories than Spark follows', () => {
  it.each(PLACES)(
    'still ask before a write outside after %i changes from %s',
    async (count, cwd) => {
      for (const act of ["echo 'touch x' | sh", 'touch x', 'echo hi > x', 'mv a b']) {
        const command = `${visits(count)}cd /etc; ${act}`;
        for (const posture of POSTURES) {
          expect(await decided(posture, request(command, cwd))).toMatchObject({ verdict: 'ask' });
        }
      }
    },
  );

  it.each(PLACES)('still refuse a secret file after %i changes from %s', async (count, cwd) => {
    const ignore = ['config/private.txt'];
    for (const act of [
      "echo 'touch private.txt' | sh",
      'touch private.txt',
      'echo hi > private.txt',
    ]) {
      const command = `${visits(count)}cd /work/app/config; ${act}`;
      for (const posture of POSTURES) {
        const decision = await decided(posture, request(command, cwd, ignore), DENIES_SECRET_EDITS);
        expect(decision).toMatchObject({ verdict: 'reject' });
      }
    }
  });

  it.each(PLACES)(
    'still ask before moving the folder after %i changes from %s',
    async (count, cwd) => {
      const command = `${visits(count)}cd /work/app; echo 'mv . ../kept' | sh`;
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command, cwd))).toMatchObject({ verdict: 'ask' });
      }
    },
  );

  it.each(['cp a "$DEST/x"', 'cd "$D"; touch x', 'cd "$D" && echo hi > x'])(
    'are not an unknown place, which follows the mode in Full access: %s',
    async (command) => {
      expect(await decided('full_access', request(command))).toEqual(FOLLOWS_MODE);
    },
  );
});

describe('a secret file named after a directory change', () => {
  it.each(['cd config && touch private.txt', 'cd config; echo hi > private.txt'])(
    'is found where the command runs: %s',
    async (command) => {
      for (const posture of POSTURES) {
        const asked = request(command, ROOT, ['config/private.txt']);
        expect(await decided(posture, asked, DENIES_SECRET_EDITS)).toMatchObject({
          verdict: 'reject',
        });
      }
    },
  );
});

describe('code that runs again or later', () => {
  it.each([
    'f() { cd /etc; }; cd /work/app && f && rm x',
    'f () { cd /etc; }\ncd /work/app && f && rm x',
    'function f { cd /etc; }; cd /work/app && f && rm x',
    'function f { cd /etc; }; f; rm x',
    'f() { rm x; }; cd /etc; f',
    `eval 'f() { cd /etc; }'; cd /work/app && f && rm x`,
    `bash -c 'f() { cd /etc; }; cd /work/app && f && rm x'`,
    'for i in 1 2; do rm x; cd /etc; done',
    'while true; do rm x; cd /etc; done',
    'for i in 1 2; do cd /work/app && rm x && cd /etc; done',
    'repeat 2 cd /etc; rm x',
    "trap 'cd /etc' DEBUG; rm x",
    'cd /etc; pushd /work/app && cd /work/app && popd && rm x',
  ])('is placed in every directory the shell is ever in: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining('/etc/x'),
      });
    }
  });

  it.each([
    'for i in 1 2 3 4; do rm -rf x; cd ..; done',
    "for i in 1 2 3 4; do rm -rf x; eval 'cd ..'; done",
    'while cd ..; do rm -rf x; done',
    'cd /work/app/sub; cd /work/app/sub && cd +1 && rm x',
    'cd /work/app/sub; cd /work/app/sub && cd -1 && rm x',
  ])('is not placed when a relative change can repeat: %s', async (command) => {
    for (const posture of POSTURES) {
      const asked = request(command, '/work/app/a/b/c');
      expect(await decided(posture, asked)).toMatchObject({ verdict: 'ask' });
    }
  });

  it.each([
    'for f in a b; do touch $f; done; cd sub && rm x',
    'for f in a b; do touch "$f.o"; done && cd sub && rm x',
    'git commit -m "wait for it" && cd sub && rm x',
    `cd sub && node -e 'setTimeout(() => {}, 1)' && rm x`,
    'cd sub && echo "function f()" && rm x',
  ])('leaves a change outside the loop where it was: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(FOLLOWS_MODE);
    }
  });
});
