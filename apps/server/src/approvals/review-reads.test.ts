import { describe, expect, it } from 'vitest';
import {
  ASK_AUTO_WHY,
  ASK_TURN_ASKS,
  NO_RUN_RULES,
  READS_ONLY_REASON,
  READS_OUTSIDE_REASON,
  SAFE_READ_WHY,
  decide,
  type ApprovalRequest,
  type DecideOptions,
} from './decide.ts';
import { noFiles } from './spark-command-fixtures.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const READ = { verdict: 'allow', by: 'level', why: SAFE_READ_WHY };

function run(command: string, agentReason: string | null = null): ApprovalRequest {
  return {
    toolCallId: 't1',
    rpcId: null,
    kind: 'execute',
    toolKind: 'execute',
    title: command,
    command,
    cwd: ROOT,
    paths: [],
    diffs: [],
    options: [],
    roots: [{ path: ROOT, ignore: [] }],
    home: '/Users/me',
    agentReason,
  };
}

async function reviewing(command: string, options: DecideOptions = {}, agentReason?: string) {
  const shell = await parseShell(command);
  return decide('read_only', run(command, agentReason ?? null), NO_RUN_RULES, [], {
    askRun: true,
    readsOnly: true,
    files: noFiles,
    shell,
    ...options,
  });
}

const GIT_READS = [
  'git log',
  'git show HEAD',
  'git show abc123:src/a.ts',
  'git diff main...HEAD',
  'git rev-parse HEAD',
  'git merge-base main HEAD',
  'git grep -n foo',
  'git blame src/a.ts',
  'git status',
  'git ls-files',
  'git ls-tree HEAD',
  'git cat-file -p HEAD',
  'git cat-file -t HEAD',
  'git cat-file -s HEAD',
  'git branch --list',
  'git branch -a',
  'git branch -r',
  'git tag --list',
];

const GH_READS = [
  'gh pr view 12',
  'gh pr diff 12',
  'gh pr checks 12',
  'gh pr list',
  'gh pr status',
  'gh run view 99',
  'gh run list',
  'gh search code foo',
  'gh search prs foo',
  'gh search issues foo',
  'gh repo view',
  'gh issue view 3',
  'gh issue list',
  'gh api repos/a/b/pulls/12',
  'gh api -X GET repos/a/b/pulls/12/comments',
];

const CHAINS = [
  'cd /work/app; git log',
  'cd /work/app && git rev-parse HEAD',
  'cd sub && git log',
  'pushd sub && git log',
  'git log 2>&1 | head -5',
  'gh pr checks 12 2>&1 | head',
  'gh pr view 12 2>/dev/null || git log -1',
  'cd /work/app; git log --oneline -3; gh pr checks 12 2>&1 | head -20',
  'git rev-parse HEAD && gh run list',
];

const WRITES = [
  'git commit -m x',
  'git push',
  'git tag v1',
  'git branch -D old',
  'gh pr comment 12 --body hi',
  'gh api -X POST repos/a/b/issues',
  'gh api repos/a/b/issues -f title=x',
  'gh api $ARGS',
  'gh api -X GET repos/a/b/issues --input /other/repo/data.json',
  'gh api repos/a/b/issues --input=data.json',
  'gh api repos/a/b/issues -F body=@/etc/hosts',
  'gh api repos/a/b/issues --field=body=@notes.md',
  'rm a.ts',
  'pnpm test',
  'git log > out.txt',
];

describe('a pull request review runs read-only git and gh commands at once', () => {
  it.each([...GIT_READS, ...GH_READS, ...CHAINS])('%s', async (command) => {
    expect(await reviewing(command)).toEqual(READ);
    expect(await reviewing(command, { askAutoWhy: ASK_AUTO_WHY })).toEqual(READ);
    expect(await reviewing(command, {}, 'Claude wants to run this')).toEqual(READ);
  });
});

describe('a pull request review refuses what it cannot prove reads', () => {
  it.each(WRITES)('%s', async (command) => {
    expect(await reviewing(command)).toMatchObject({ verdict: 'reject' });
  });

  it('names the part of a compound command that is not read-only', async () => {
    expect(await reviewing('git log && pnpm test 2>&1 | tail')).toEqual({
      verdict: 'reject',
      reason:
        'A pull request review only reads: “pnpm test” is not a command Spark knows to be read-only',
    });
  });

  it('keeps the plain reason for a single command', async () => {
    expect(await reviewing('pnpm test')).toEqual({ verdict: 'reject', reason: READS_ONLY_REASON });
  });

  it('says a cd or a read outside the folder reads outside it', async () => {
    expect(await reviewing('cd /other/repo && git log')).toEqual({
      verdict: 'reject',
      reason:
        'A pull request review only reads inside this run’s folder: “cd /other/repo” reads outside it. To read another repository, use spark_research_repo',
    });
    expect(await reviewing('grep -rn foo /other/repo')).toEqual({
      verdict: 'reject',
      reason: READS_OUTSIDE_REASON,
    });
  });
});

describe('outside a pull request review', () => {
  it('still asks before gh reads in an Ask run', async () => {
    const shell = await parseShell('gh pr view 12');
    expect(
      decide('read_only', run('gh pr view 12'), NO_RUN_RULES, [], {
        askRun: true,
        files: noFiles,
        shell,
      }),
    ).toEqual({ verdict: 'ask', reason: null, because: ASK_TURN_ASKS });
  });
});

describe('a recursive grep in a review copy', () => {
  const COPY = '/copies/run';

  async function inCopy(command: string) {
    const shell = await parseShell(command);
    return decide('read_only', { ...run(command), readable: [COPY] }, NO_RUN_RULES, [], {
      askRun: true,
      readsOnly: true,
      files: noFiles,
      shell,
    });
  }

  it.each([
    `grep -rn needle ${COPY}/repo`,
    `grep -r -e needle ${COPY}/repo`,
    `grep -r --regexp=needle ${COPY}/repo`,
    `grep -rn -- -needle ${COPY}/repo`,
    `grep -rne needle ${COPY}/repo`,
  ])('runs %s at once', async (command) => {
    expect(await inCopy(command)).toEqual(READ);
  });

  it.each([
    `grep -r -eneedle /other/repo ${COPY}/repo`,
    `grep -rnefoo /other/repo ${COPY}/repo`,
    `grep -r -f${COPY}/p /other/repo`,
    `grep -r -- -x /other/repo ${COPY}/repo`,
    `grep -r needle ${COPY}/repo/*/../../../outside`,
    `grep -r needle ${COPY}/repo/../x`,
    `grep -rS needle ${COPY}/repo`,
    `grep -rO needle ${COPY}/repo`,
    `cd sub && grep -rn needle ../../copies/run/x`,
    `cd sub && cat ../../copies/run/x`,
  ])('refuses %s', async (command) => {
    expect(await inCopy(command)).toMatchObject({ verdict: 'reject' });
  });
});

describe('a plain grep with a pattern flag at the end of a cluster', () => {
  it('is still a read', async () => {
    expect(await reviewing('grep -ne foo a.ts')).toEqual(READ);
  });
});

describe('gh reads in a review', () => {
  it.each(['/work/app/gh pr view 12', './gh pr view 12', '/usr/local/bin/gh pr view 12'])(
    'count only for the gh on PATH, not %s',
    async (command) => {
      expect(await reviewing(command)).toMatchObject({ verdict: 'reject' });
    },
  );
});
