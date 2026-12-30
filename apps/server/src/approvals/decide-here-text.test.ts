import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { NEVER_ASK_LISTS, NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const HOME = '/Users/me';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const RUNS = { verdict: 'allow', by: 'level' };
const KNOWN = {
  verdict: 'ask',
  reason: 'This changes /etc/x, which is outside the camp folders',
  outsideWrite: true,
};
const UNPLACED = {
  verdict: 'ask',
  reason: 'Spark could not tell where this command writes, so it asks',
  outsideWrite: true,
};
const DESTROY_CARD = {
  verdict: 'ask',
  reason: 'Spark cannot undo this deletion',
  destroy: ['AWS · s3 rm s3://fake/test'],
};
const SEPARATE = {
  verdict: 'reject',
  reason: 'Run cloud deletes separately from other protected actions.',
};
const POSTURES = ['auto', 'full_access'] as const;

const SHELL_SCRIPTS = [
  'bash <<EOF\necho x > /etc/x\nEOF',
  "bash <<'EOF'\necho x > /etc/x\nEOF",
  'bash <<EOF\ntouch /etc/x\nEOF',
  'sudo bash <<EOF\necho x > /etc/x\nEOF',
  "bash -c 'bash <<EOF\necho x > /etc/x\nEOF'",
  'zsh -lc "bash <<EOF\necho x > /etc/x\nEOF"',
];

const SHELL_STDIN = [
  'bash -s <<EOF\necho x > /etc/x\nEOF',
  "sh <<< 'echo x > /etc/x'",
  'cat <<EOF | bash\necho x > /etc/x\nEOF',
  'cat <<EOF | bash\ntouch /etc/x\nEOF',
  'zsh -lc "bash -s <<EOF\necho x > /etc/x\nEOF"',
  `zsh -lc "sh <<< 'echo x > /etc/x'"`,
];

const DATA = [
  'cat <<EOF\necho x > /etc/x\nEOF',
  'cat > notes.txt <<EOF\na => /etc/x\nEOF',
  "node <<'EOF'\nconst f=x=>/etc/.test(x)\nEOF",
  "python3 - <<'EOF'\nprint(1 > /etc/x)\nEOF",
  "cat <<< 'a > /etc/x'",
  'zsh -lc "cat <<EOF\necho x > /etc/x\nEOF"',
  'zsh -lc "cat > notes.md <<EOF\nsee a -> /etc/x\nEOF"',
  'zsh -lc "node <<\'EOF\'\nconst f=x=>/etc/.test(x)\nEOF"',
  `zsh -lc "cat <<< 'a > /etc/x'"`,
];

const CLOUD_DELETE = 'aws s3 rm s3://fake/test';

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

async function decided(
  posture: ModePosture,
  command: string,
  rules: SparkRuleSet = NO_SPARK_RULES,
) {
  return decide(posture, request(command), NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: await parseShell(command),
    browserData: null,
    sparkRules: { rules, once: [] },
  });
}

describe('here-text fed to a shell', () => {
  it.each(SHELL_SCRIPTS)('is read as a script, so its write asks: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(KNOWN);
  });

  it.each(SHELL_STDIN)('is a write Spark cannot place when unread: %s', async (command) => {
    expect(await decided('auto', command)).toEqual(UNPLACED);
    expect(await decided('full_access', command)).toEqual(RUNS);
  });
});

describe('here-text fed to another program', () => {
  it.each(DATA)('is data and is not read for redirects: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(RUNS);
  });
});

describe('a cloud delete beside a write Spark cannot place', () => {
  const mixed = `${CLOUD_DELETE}; echo rm -rf /tmp | sh`;

  it('gets the delete card in the most permissive mode', async () => {
    expect(await decided('full_access', mixed)).toEqual(DESTROY_CARD);
  });

  it('is refused in other modes, where the write asks by itself', async () => {
    expect(await decided('auto', mixed)).toEqual(SEPARATE);
  });

  it('is refused in every mode when WriteOutside is named in the rules', async () => {
    const rules = { ...NO_SPARK_RULES, user: { ...NO_RULE_LISTS, ask: ['WriteOutside'] } };
    expect(await decided('full_access', mixed, rules)).toEqual(SEPARATE);
  });

  it('is refused in every mode beside a known path outside', async () => {
    const command = `${CLOUD_DELETE}; touch /etc/x`;
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(SEPARATE);
  });

  it('gets the delete card under Never ask when the company asks about deletes', async () => {
    const rules = { managed: { ...NO_RULE_LISTS, ask: ['Destroy'] }, user: NEVER_ASK_LISTS };
    for (const posture of POSTURES) {
      expect(await decided(posture, mixed, rules)).toEqual(DESTROY_CARD);
    }
  });

  it('runs under Never ask with no company rule', async () => {
    const rules = { managed: NO_RULE_LISTS, user: NEVER_ASK_LISTS };
    expect(await decided('full_access', mixed, rules)).toEqual(RUNS);
  });
});
