import { describe, expect, it, vi } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import type * as CommandTreeModule from './command-tree.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import type * as GitWorktreesModule from './git-worktrees.ts';
import { railMatrix, type RailCase } from './known-target-matrix.ts';
import type * as WriteTargetsModule from './write-targets.ts';

vi.mock('./command-tree.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof CommandTreeModule>();
  return { ...actual, commandTree: () => ({ ...actual.commandTree(''), opaque: true }) };
});

vi.mock('./write-targets.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof WriteTargetsModule>();
  return {
    ...actual,
    placedWriteTargets: () => ({ known: [], byLiteralPart: [], unread: true }),
    movedAway: () => [],
    writeTargets: () => null,
  };
});

vi.mock('./git-worktrees.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof GitWorktreesModule>();
  return {
    ...actual,
    worktreeAdds: () => [],
    knownWorktreeAdds: () => [],
    unplacedWorktreeAdds: () => [],
    worktreeRemoves: () => [],
  };
});

vi.mock('./unread-writes.ts', () => ({ unreadWriteTargets: () => [] }));

const ROOT = '/work/app';
const HOME = '/Users/me';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const SECRET_EDITS_ASK: SparkRuleSet = {
  ...NO_SPARK_RULES,
  user: { ...NO_RULE_LISTS, ask: ['SecretFile(edit)'] },
};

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
    roots: [ROOT, `${HOME}/repo`].map((path) => ({ path, ignore: [] })),
    home: HOME,
  };
}

function decided(posture: ModePosture, command: string, outsideWriteGrant: boolean) {
  return decide(posture, request(command), NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: null,
    browserData: null,
    sparkRules: { rules: SECRET_EDITS_ASK, once: [] },
    outsideWriteGrant,
  });
}

function asked(item: RailCase) {
  return item.reason === null
    ? { verdict: 'ask', secretFiles: [item.secretFile] }
    : { verdict: 'ask', reason: item.reason };
}

function byRail(items: readonly RailCase[]): [string, RailCase[]][] {
  const groups = new Map<string, RailCase[]>();
  for (const item of items) groups.set(item.rail, [...(groups.get(item.rail) ?? []), item]);
  return [...groups];
}

describe('the scan of the raw text, when the reader finds nothing in an unread command', () => {
  describe.each(byRail(railMatrix(ROOT, '~/repo')))('%s', (_rail, items) => {
    it.each(items)('asks in every mode: $command', (item) => {
      expect(decided('auto', item.command, false)).toMatchObject(asked(item));
      expect(decided('full_access', item.command, false)).toMatchObject(asked(item));
    });

    it.each(items)('$afterGrant once outside writes are allowed: $command', (item) => {
      const decision = decided('full_access', item.command, true);
      if (item.afterGrant === 'asks') expect(decision).toMatchObject(asked(item));
      else expect(decision).toEqual({ verdict: 'allow', by: 'level' });
    });
  });

  it.each(['touch ./$DIR/.env', 'echo K=1 > "$DIR/.env"', 'cp a $(pwd)/.env'])(
    'asks for a secret file under a folder it cannot place: %s',
    (command) => {
      const asked = { verdict: 'ask', secretFiles: [expect.stringMatching(/\/\.env$/)] };
      expect(decided('auto', command, false)).toMatchObject(asked);
      for (const grant of [false, true]) {
        expect(decided('full_access', command, grant)).toMatchObject(asked);
      }
    },
  );

  it.each(['rm $DIR/.env', 'rm ./$DIR/.env', 'rm -rf "$V"'])(
    'asks about a delete it cannot place, also once outside writes are allowed: %s',
    (command) => {
      const asked = { verdict: 'ask', reason: 'Deleting outside the repo always asks' };
      expect(decided('auto', command, false)).toEqual(asked);
      for (const grant of [false, true]) {
        expect(decided('full_access', command, grant)).toEqual(asked);
      }
    },
  );
});
