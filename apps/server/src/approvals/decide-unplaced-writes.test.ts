import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const HOME = '/Users/me';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const UNPLACED = {
  verdict: 'ask',
  reason: 'Spark could not tell where this command writes, so it asks',
  outsideWrite: true,
};
const LOWER_POSTURES = ['asks', 'edits', 'auto', 'denies', 'unknown'] as const;

const UNREAD = [
  'python3 "$(pwd)/build.py" ~/data > out.txt',
  'ruby "$(pwd)/gen.rb" /srv/data > out.txt',
];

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
    home: HOME,
  };
}

const userRules = (lists: Partial<SparkRuleSet['user']>): SparkRuleSet => ({
  ...NO_SPARK_RULES,
  user: { ...NO_RULE_LISTS, ...lists },
});

const companyRules = (lists: Partial<SparkRuleSet['managed']>): SparkRuleSet => ({
  ...NO_SPARK_RULES,
  managed: { ...NO_RULE_LISTS, ...lists },
});

async function decided(
  posture: ModePosture,
  command: string,
  rules: SparkRuleSet = NO_SPARK_RULES,
  outsideWriteGrant = false,
) {
  return decide(posture, request(command), NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: await parseShell(command),
    browserData: null,
    sparkRules: { rules, once: [] },
    outsideWriteGrant,
  });
}

describe('a command Spark cannot read, with no WriteOutside rule', () => {
  it.each(UNREAD)('runs without a card in the most permissive mode: %s', async (command) => {
    expect(await decided('full_access', command)).toEqual({ verdict: 'allow', by: 'level' });
  });

  it.each(UNREAD)('asks in every other mode: %s', async (command) => {
    for (const posture of LOWER_POSTURES) {
      expect(await decided(posture, command)).toEqual(UNPLACED);
    }
  });

  it('runs a worktree add at a path held in a variable without a card', async () => {
    const command = 'git worktree add "$DEST/review"';
    expect(await decided('full_access', command)).toEqual({ verdict: 'allow', by: 'level' });
    expect(await decided('auto', command)).toEqual(UNPLACED);
  });
});

describe('the most permissive mode still asks, with no WriteOutside rule', () => {
  it.each([
    ['cp a.txt ~/b.txt', 'This changes ~/b.txt, which is outside the camp folders'],
    ['echo x > /etc/hosts', 'This changes /etc/hosts, which is outside the camp folders'],
    ['git worktree add /opt/review', 'This changes /opt/review, which is outside the camp folders'],
  ])('before a write to a known path outside: %s', async (command, reason) => {
    expect(await decided('full_access', command)).toEqual({
      verdict: 'ask',
      reason,
      outsideWrite: true,
    });
  });

  it.each([
    'cp a.txt /etc/$NAME',
    'echo x > /etc/$NAME',
    'cp a.txt $DIR/../../etc/x',
    'git worktree add "/opt/$NAME"',
  ])('when the literal part of a target leaves the camp folders: %s', async (command) => {
    expect(await decided('full_access', command)).toEqual(UNPLACED);
  });

  it('before a known write outside that follows a command it cannot read', async () => {
    const command = 'cp a "$HOME/.zshrc.$(date +%s)" && cp a.txt ~/b.txt';
    expect(await decided('full_access', command)).toEqual({
      verdict: 'ask',
      reason: 'This changes ~/b.txt, which is outside the camp folders',
      outsideWrite: true,
    });
  });

  it('before a delete outside, placed or not', async () => {
    expect(await decided('full_access', 'rm -rf ~/old')).toEqual({
      verdict: 'ask',
      reason: 'This deletes ~/old, which is outside the camp folders',
    });
    expect(await decided('full_access', 'echo "$(date)" > log.txt; rm -rf "$X/y"')).toEqual({
      verdict: 'ask',
      reason: 'Deleting outside the repo always asks',
    });
  });

  it('before a secret file changes in a command it cannot read', async () => {
    const rules = userRules({ ask: ['SecretFile(edit)'] });
    const command = 'python3 "$(pwd)/build.py" ~/data > out.txt && echo KEY=1 > .env';
    expect(await decided('full_access', command, rules)).toEqual({
      verdict: 'ask',
      reason: 'This uses .env, a secret file, in a command that does more than read it',
      secretFiles: ['.env'],
    });
  });
});

describe('an explicit WriteOutside rule keeps its meaning in the most permissive mode', () => {
  it.each(UNREAD)('asks when your rules ask: %s', async (command) => {
    const rules = userRules({ ask: ['WriteOutside'] });
    expect(await decided('full_access', command, rules)).toEqual(UNPLACED);
  });

  it.each(UNREAD)('asks when the company file asks: %s', async (command) => {
    const rules = companyRules({ ask: ['WriteOutside'] });
    expect(await decided('full_access', command, rules)).toEqual(UNPLACED);
  });

  it('asks when the company file asks and your rules allow', async () => {
    const rules: SparkRuleSet = {
      managed: { ...NO_RULE_LISTS, ask: ['WriteOutside'] },
      user: { ...NO_RULE_LISTS, allow: ['WriteOutside'] },
    };
    expect(await decided('full_access', UNREAD[0]!, rules)).toEqual(UNPLACED);
  });

  it('refuses when a rule denies', async () => {
    const rules = userRules({ deny: ['WriteOutside'] });
    expect(await decided('full_access', UNREAD[0]!, rules)).toEqual({
      verdict: 'reject',
      reason: 'Spark could not tell where this command writes, so it asks',
    });
  });

  it('follows the mode in every mode when a rule allows', async () => {
    const rules = userRules({ allow: ['WriteOutside'] });
    expect(await decided('auto', UNREAD[0]!, rules)).toEqual({ verdict: 'allow', by: 'level' });
    expect(await decided('auto', 'cp a.txt ~/b.txt', rules)).toEqual({
      verdict: 'allow',
      by: 'level',
    });
  });
});

describe('Allow for this session with a command Spark cannot read', () => {
  it('still follows the mode below the most permissive one', async () => {
    expect(await decided('auto', UNREAD[0]!, NO_SPARK_RULES, true)).toEqual({
      verdict: 'allow',
      by: 'level',
    });
    expect(await decided('auto', 'cp a.txt /etc/$NAME', NO_SPARK_RULES, true)).toEqual({
      verdict: 'allow',
      by: 'level',
    });
  });
});
