import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { commandTree } from './command-tree.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import {
  campMoveMatrix,
  hereOpenerMatrix,
  hostileMatrix,
  railMatrix,
  secretMatrix,
  writeMatrix,
  type MatrixCase,
  type RailCase,
} from './known-target-matrix.ts';
import { parseShell } from './shell-parse.ts';
import { corpusCases } from './spark-rules-corpus.ts';

const ROOT = '/work/app';
const OTHER_ROOT = '/Users/me/repo';
const HOME = '/Users/me';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;

const UNREAD_PARTS = ['sh -s', 'echo "$(date)"', 'curl -s https://example.com/x.sh | sh'];
const KNOWN_PARTS: [string, string][] = [
  ['echo x > /Users/me/notes.txt', '~/notes.txt'],
  ['echo x >> /etc/x', '/etc/x'],
  ['cp a /etc/x', '/etc/x'],
  ['touch ~/notes.txt', '~/notes.txt'],
  ['tee /etc/x < a', '/etc/x'],
  ['mv a ../elsewhere/a', '/work/elsewhere/a'],
  ['git worktree add /opt/review', '/opt/review'],
];
const UNKNOWN_WRITES = [
  'cp a "$(mktemp -d)/x"',
  'git worktree add "$DEST/other"',
  'cp a "$DEST/x"',
];

const mixed = (parts: readonly string[]): [string, string][] =>
  KNOWN_PARTS.flatMap(([known, label]) =>
    parts.flatMap((other): [string, string][] => [
      [`${known}; ${other}`, label],
      [`${other}; ${known}`, label],
      [`bash -c '${known}; ${other}'`, label],
      [
        `/bin/zsh -lc "${known.replaceAll('"', '\\"')}; ${other.replaceAll('"', '\\"').replaceAll('$', '\\$')}"`,
        label,
      ],
    ]),
  );

function request(command: string, roots = [ROOT]): ApprovalRequest {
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
    roots: roots.map((path) => ({ path, ignore: [] })),
    home: HOME,
  };
}

async function decided(
  posture: ModePosture,
  asked: ApprovalRequest,
  rules = NO_SPARK_RULES,
  outsideWriteGrant = false,
) {
  return decide(posture, asked, NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: asked.command ? await parseShell(asked.command) : null,
    browserData: null,
    sparkRules: { rules, once: [] },
    outsideWriteGrant,
  });
}

describe('a readable target outside the camp folders, beside a part Spark cannot read', () => {
  it.each([...mixed(UNREAD_PARTS), ...mixed(UNKNOWN_WRITES)])(
    'asks by name in every mode: %s',
    async (command, label) => {
      for (const posture of POSTURES) {
        const decision = await decided(posture, request(command));
        expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
        expect(decision).toHaveProperty('reason', expect.stringContaining(label));
      }
    },
  );

  it.each(['rm -rf /etc/x; cp a "$(mktemp)"', `bash -c 'rm -rf ~/old; sh -s'`])(
    'asks before a known delete beside an unknown write: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command))).toMatchObject({ verdict: 'ask' });
      }
    },
  );

  it.each(UNKNOWN_WRITES)('follows the mode with only an unknown write: %s', async (command) => {
    expect(await decided('full_access', request(command))).toEqual({
      verdict: 'allow',
      by: 'level',
    });
  });
});

const GENERIC_DELETE = 'Deleting outside the repo always asks';

async function unasked(
  items: readonly MatrixCase[],
  roots = [ROOT],
  rules = NO_SPARK_RULES,
): Promise<string[]> {
  const missed: string[] = [];
  for (const { command, named } of items) {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request(command, roots), rules);
      const reason = decision.verdict === 'ask' ? decision.reason : null;
      const names = named === null || reason === GENERIC_DELETE || reason?.includes(named);
      if (reason === null || !names) missed.push(`${posture}: ${command} => ${reason}`);
    }
  }
  return missed;
}

function byWrapperAndTarget(items: readonly MatrixCase[]): [string, MatrixCase[]][] {
  const groups = new Map<string, MatrixCase[]>();
  for (const item of items) {
    const key = `${item.wrapper}, ${item.target}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups];
}

describe('every write form, in every construct Spark enters, beside an unread part', () => {
  const all = writeMatrix();

  it('covers the whole matrix', () => {
    expect(all.length).toBeGreaterThan(30000);
  });

  it.each(byWrapperAndTarget(all))('asks in every mode: %s', async (_group, items) => {
    expect(await unasked(items)).toEqual([]);
  });
});

describe('a secret file changed in every construct Spark enters, beside an unread part', () => {
  const rules: SparkRuleSet = {
    ...NO_SPARK_RULES,
    user: { ...NO_RULE_LISTS, ask: ['SecretFile(edit)'] },
  };

  it.each(byWrapperAndTarget(secretMatrix()))('asks in every mode: %s', async (_group, items) => {
    expect(await unasked(items, [ROOT], rules)).toEqual([]);
  });
});

describe('a directory change inside a substitution', () => {
  it('does not move the commands after it', async () => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request('echo "$(cd /etc; pwd)"; rm local.txt'));
      expect(decision).toEqual({ verdict: 'allow', by: 'level' });
    }
  });

  it.each(['echo "$(cd /etc; rm x)"', 'cd /etc; echo "$(rm x)"'])(
    'still places a delete inside it: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command))).toMatchObject({
          verdict: 'ask',
          reason: 'This deletes /etc/x, which is outside the camp folders',
        });
      }
    },
  );
});

describe('a script given to a shell', () => {
  const deletes = (named: string) => ({
    verdict: 'ask',
    reason: `This deletes ${named}, which is outside the camp folders`,
  });

  it.each([
    "cd /etc; bash <<< 'rm -rf x'",
    'cd /etc && sh <<EOF\nrm x\nEOF',
    "cd /etc; bash -c 'rm x'",
    "cd /etc; echo hi; bash <<< 'rm x'; cd /srv",
    "eval 'cd /etc'; rm x",
    "eval 'cd /etc'; bash <<< 'rm x'",
    "bash <<< 'cd /etc; rm x'",
    `bash -c "cd /etc; bash <<< 'rm x'"`,
  ])('starts in the directory the command before it moved to: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(deletes('/etc/x'));
    }
  });

  it.each([
    "source /dev/stdin <<< 'cd /etc'; rm x",
    '. /dev/stdin <<EOF\ncd /etc\nEOF\nrm x',
    ". <<< 'cd /etc'; rm x",
    ". /dev/fd/0 <<< 'cd /etc'; rm x",
    'source <(cat <<EOF\ncd /etc\nEOF\n); rm x',
    'eval "$(cat <<EOF\ncd /etc\nEOF\n)"; rm x',
    'cd /etc; eval "$(cat <<EOF\nrm x\nEOF\n)"',
    "cd /etc; source /dev/stdin <<< 'rm x'",
    "ssh host <<< 'cd /etc'; rm x",
    'cd /etc | true; rm x',
    'true | cd /etc; rm x',
    '( cd /etc ); rm x',
    '{ cd /etc; }; rm x',
  ])(
    'moves what follows when the current shell may be the one that runs it: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command))).toEqual(deletes('/etc/x'));
      }
    },
  );

  it.each([
    "bash <<< 'cd /etc'; rm x",
    "bash -c 'cd /etc'; rm x",
    'sh <<EOF\ncd /etc\nEOF\nrm x',
    'sudo bash <<EOF\ncd /etc\nEOF\nrm x',
    "/bin/zsh <<< 'cd /etc'; rm x",
    "bash <<< 'rm x'; cd /etc",
    "bash -c 'rm x'; cd /etc",
  ])('keeps its own directory changes, and is not moved by a later one: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual({ verdict: 'allow', by: 'level' });
    }
  });
});

describe('a worktree at a path Spark cannot place, beside code it does not read', () => {
  const rules: SparkRuleSet = {
    ...NO_SPARK_RULES,
    user: { ...NO_RULE_LISTS, ask: ['SecretFile(edit)'] },
  };
  const beside = (inner: string) =>
    `git worktree add "$DEST/w"; python3 -c 'import os; os.system("${inner}")'`;
  const deletes = (named: string) => ({
    verdict: 'ask',
    reason: `This deletes ${named}, which is outside the camp folders`,
  });

  it.each([
    ['rm /etc/x', deletes('/etc/x')],
    ['rm -rf /work/app', deletes('/work/app')],
    ['rm -rf .', deletes('/work/app')],
    ['git worktree remove /opt/w', deletes('/opt/w')],
    ['rm .env', { verdict: 'ask', secretFiles: ['.env'] }],
    ['echo K=1 > .env', { verdict: 'ask', secretFiles: ['.env'] }],
  ])('asks in every mode, also once outside writes are allowed: %s', async (inner, asked) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(beside(inner)), rules)).toMatchObject(asked);
    }
    const granted = await decided('full_access', request(beside(inner)), rules, true);
    expect(granted).toMatchObject(asked);
  });

  it.each([
    ['cp a /etc/x', '/etc/x'],
    ['mv /work/app /tmp/x', '/work/app'],
    ['mv $PWD /tmp/x', '/work/app'],
  ])('asks by name in every mode: %s', async (inner, named) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(beside(inner)), rules)).toMatchObject({
        verdict: 'ask',
        reason: `This changes ${named}, which is outside the camp folders`,
        outsideWrite: true,
      });
    }
  });
});

describe('a write target that another command reads', () => {
  it.each(["bash -c 'cp a /etc/x; cat < /etc/x'", 'cp a /etc/x; cat < /etc/x'])(
    'still asks in every mode: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command))).toEqual({
          verdict: 'ask',
          reason: 'This changes /etc/x, which is outside the camp folders',
          outsideWrite: true,
        });
      }
    },
  );
});

describe('each rail, read from a command Spark reads whole', () => {
  const rules: SparkRuleSet = {
    ...NO_SPARK_RULES,
    user: { ...NO_RULE_LISTS, ask: ['SecretFile(edit)'] },
  };
  const asked = (item: RailCase) =>
    item.reason === null
      ? { verdict: 'ask', secretFiles: [item.secretFile] }
      : { verdict: 'ask', reason: item.reason };
  const roots = [ROOT, OTHER_ROOT];

  it.each(railMatrix(ROOT, '~/repo'))('$rail asks in every mode: $command', async (item) => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request(item.command, roots), rules);
      expect(decision).toMatchObject(asked(item));
    }
  });

  it.each(railMatrix(ROOT, '~/repo'))(
    '$rail $afterGrant once outside writes are allowed: $command',
    async (item) => {
      const decision = await decided('full_access', request(item.command, roots), rules, true);
      if (item.afterGrant === 'asks') expect(decision).toMatchObject(asked(item));
      else expect(decision).toEqual({ verdict: 'allow', by: 'level' });
    },
  );
});

describe('a command nested deeper than Spark reads', () => {
  it('is decided without failing, and asks when an outside path shows', async () => {
    const deep = `${'echo "$( '.repeat(10000)}cp a /etc/x${' )"'.repeat(10000)}`;
    const decision = await decided('full_access', request(deep));
    expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
    const plain = `${'echo "$( '.repeat(10000)}date${' )"'.repeat(10000)}`;
    expect(commandTree(plain).opaque).toBe(true);
    expect(await decided('full_access', request(plain))).toHaveProperty('verdict');
  }, 120_000);
});

describe('a redirect after a here-document delimiter, inside a quoted substitution', () => {
  it.each(byWrapperAndTarget(hereOpenerMatrix()))(
    'asks in every mode: %s',
    async (_group, items) => {
      expect(await unasked(items)).toEqual([]);
    },
  );
});

describe('a redirect outside, in shapes that are hard to parse', () => {
  it.each(hostileMatrix())('asks by name in every mode: %s', async (command) => {
    expect(await unasked([{ command, named: '/etc/x', wrapper: '', target: '' }])).toEqual([]);
  });
});

describe('text Spark cannot read as commands, with the shape of a write outside', () => {
  it.each([
    ['echo "cp a /etc/x" | sh', '/etc/x'],
    [`printf 'touch ~/x\\n' | bash`, '~/x'],
    ['echo "echo x > /etc/x" | bash -s', '/etc/x'],
    ['echo "run: cp a /etc/x $(date)"', '/etc/x'],
    ['git worktree add "$DEST/x"; echo "cp a /etc/x"', '/etc/x'],
  ])('asks by name in every mode: %s', async (command, named) => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request(command));
      expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
      expect(decision).toHaveProperty('reason', expect.stringContaining(named));
    }
  });

  it.each(['echo "cp a /opt/$NAME" | sh', 'echo "echo x > $HOME/wt/$X" | sh'])(
    'asks without a name when the path has a variable: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command))).toMatchObject({
          verdict: 'ask',
          reason: 'Spark could not tell where this command writes, so it asks',
        });
      }
    },
  );

  it.each([
    'echo "run: cp a /etc/x"',
    'git commit -m "moved to /etc/x"',
    'echo "see ~/notes"',
    'git commit -m "moved to /etc/x on $(date)"',
    'echo "see ~/notes $(date)"',
    'echo "cp a /tmp/x" | sh',
    'echo "cp a b > out.txt" | sh',
  ])('follows the mode without that shape, or in a command read whole: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual({ verdict: 'allow', by: 'level' });
    }
  });

  it('stays quiet when a WriteOutside rule allows writing outside', async () => {
    const rules: SparkRuleSet = {
      ...NO_SPARK_RULES,
      user: { ...NO_RULE_LISTS, allow: ['WriteOutside'] },
    };
    const decision = await decided('full_access', request('echo "cp a /etc/x" | sh'), rules);
    expect(decision).toEqual({ verdict: 'allow', by: 'level' });
  });
});

describe('a write four shells deep, beside an unread part', () => {
  it('asks by name in every mode', async () => {
    const deep = `bash -c 'sh -c "bash -c \\"sh -c \\\\\\"cp a /etc/x\\\\\\"\\""'; echo "$(date)"`;
    for (const posture of POSTURES) {
      const decision = await decided(posture, request(deep));
      expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
      expect(decision).toHaveProperty('reason', expect.stringContaining('/etc/x'));
    }
  });
});

describe('a camp folder moved in every construct Spark enters, beside an unread part', () => {
  const roots = [ROOT, OTHER_ROOT];
  const moves = campMoveMatrix([ROOT, '"$HOME/repo"']).map((item) =>
    item.named === ROOT ? item : { ...item, named: '~/repo' },
  );

  it.each(byWrapperAndTarget(moves))('asks by name in every mode: %s', async (_group, items) => {
    expect(await unasked(items, roots)).toEqual([]);
  });
});

describe('a camp folder as the source of a move', () => {
  it.each(['mv "$HOME/repo" .', 'mv ${HOME}/repo /tmp/x', 'mv ~/repo .'])(
    'asks when the source is under the home folder: %s',
    async (command) => {
      for (const posture of POSTURES) {
        const decision = await decided(posture, request(command, [ROOT, OTHER_ROOT]));
        expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
        expect(decision).toHaveProperty('reason', expect.stringContaining('~/repo'));
      }
    },
  );

  const nativeMove = (paths: string[]): ApprovalRequest => ({
    ...request('', [ROOT, '/work/other']),
    kind: 'edit',
    toolKind: 'move',
    command: null,
    cwd: null,
    paths,
  });

  it('asks for a move request without a command that names a camp folder', async () => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, nativeMove([ROOT, '/work/other/moved']));
      expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
    }
  });

  it('refuses that move under a WriteOutside deny', async () => {
    const rules: SparkRuleSet = {
      ...NO_SPARK_RULES,
      user: { ...NO_RULE_LISTS, deny: ['WriteOutside'] },
    };
    const decision = await decided('full_access', nativeMove([ROOT, '/work/other/moved']), rules);
    expect(decision).toMatchObject({ verdict: 'reject' });
  });

  it('lets a move between files inside the camp folders follow the mode', async () => {
    const decision = await decided('auto', nativeMove([`${ROOT}/a.ts`, '/work/other/a.ts']));
    expect(decision).toMatchObject({ verdict: 'allow' });
  });
});

describe('the rules corpus in the most permissive mode, with no WriteOutside rule', () => {
  const verdict = (item: ReturnType<typeof corpusCases>[number], posture: ModePosture) =>
    decide(posture, item.request, NO_RUN_RULES, [], {
      ...item.options,
      browserData: null,
      sparkRules: { rules: NO_SPARK_RULES, once: [] },
    });

  it('runs without a card only commands that ask about a write Spark cannot place', () => {
    const relaxed = corpusCases().filter((item) => {
      const asked = verdict(item, 'auto');
      return asked.verdict === 'ask' && verdict(item, 'full_access').verdict === 'allow';
    });
    for (const item of relaxed) {
      expect(verdict(item, 'auto')).toMatchObject({
        reason: 'Spark could not tell where this command writes, so it asks',
      });
    }
    expect(relaxed.map((item) => item.request.command)).toEqual([]);
  });
});
