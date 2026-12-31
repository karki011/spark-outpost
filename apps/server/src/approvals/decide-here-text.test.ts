import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { NEVER_ASK_LISTS, NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { HERESTRING, hereStringText } from './inline-code.ts';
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
  'sh <<< "echo x \\\n > /etc/x"',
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

const WRITES = '\necho x > /etc/x\nEOF';

const SHELL_BY_ANOTHER_NAME = [
  `/usr/bin/env bash <<EOF${WRITES}`,
  `/bin/bash <<EOF${WRITES}`,
  `/usr/bin/sudo bash <<EOF${WRITES}`,
  `sudo -n bash <<EOF${WRITES}`,
  `sudo -u x bash <<EOF${WRITES}`,
  `env -i bash <<EOF${WRITES}`,
  `env FOO=1 bash <<EOF${WRITES}`,
  `command bash <<EOF${WRITES}`,
  `exec bash <<EOF${WRITES}`,
  `nohup bash <<EOF${WRITES}`,
  `time bash <<EOF${WRITES}`,
  `nice bash <<EOF${WRITES}`,
  `<<EOF bash${WRITES}`,
  `2>/dev/null bash <<EOF${WRITES}`,
  `if true; then bash <<EOF${WRITES}\nfi`,
  `while true; do sh <<EOF${WRITES}\ndone`,
  `{ bash <<EOF${WRITES}\n}`,
  `( bash <<EOF${WRITES}\n)`,
  `! bash <<EOF${WRITES}`,
  `source /dev/stdin <<EOF${WRITES}`,
  `. /dev/stdin <<EOF${WRITES}`,
  `mystery-tool <<EOF${WRITES}`,
  `zsh -lc "/usr/bin/env bash <<EOF${WRITES}"`,
];

const PASSED_ON_TO_A_SHELL = [
  `xargs sh -c <<EOF${WRITES}`,
  `cat <<EOF |& bash${WRITES}`,
  `cat <<EOF | sudo -n bash${WRITES}`,
  `cat <<EOF | env bash${WRITES}`,
  `cat <<EOF | /bin/sh${WRITES}`,
  `cat <<EOF | \\${WRITES}\nbash`,
  `cat <<EOF |${WRITES}\nbash`,
  `cat <<EOF | tee x | bash${WRITES}`,
  `cat <<EOF | xargs -0 sh -c${WRITES}`,
  `bash <(cat <<EOF${WRITES}\n)`,
  `eval "$(cat <<EOF${WRITES}\n)"`,
  `bash -c "$(cat <<EOF${WRITES}\n)"`,
  `echo "$(cat <<EOF${WRITES}\n)" | bash`,
  `$SHELL <<EOF${WRITES}`,
  `eval "$(cat <<< 'echo x > /etc/x')"`,
  `/bin/sh <<< 'echo x > /etc/x'`,
  `cat <<< 'echo x > /etc/x' | bash`,
  `zsh -lc "cat <<EOF | sudo -n bash${WRITES}"`,
  `zsh -lc "eval \\"\\$(cat <<EOF${WRITES}\n)\\""`,
];

const MORE_DATA = [
  `/usr/bin/python3.12 - <<EOF${WRITES}`,
  `sudo tee notes.txt <<EOF${WRITES}`,
  `cat <<EOF | grep x | wc -l${WRITES}`,
  `cat <<EOF > notes.txt${WRITES}`,
  `cat <<EOF && echo done${WRITES}`,
  `if true; then cat > notes.txt <<EOF${WRITES}\nfi`,
  'git commit -F - <<EOF\nMove a -> /etc/x\nEOF',
  `jq . <<< '{"a": "> /etc/x"}'`,
  'mystery-tool <<EOF\nfoo > bar\nEOF',
];

const OPENED_ON_AN_EARLIER_LINE = [
  `bash -c "$(\n cat <<'EOF'${WRITES}\n)"`,
  `eval "$(\n cat <<EOF${WRITES}\n)"`,
  `bash <(\n cat <<EOF${WRITES}\n)`,
  `(\n cat <<EOF${WRITES}\n) | bash`,
  `{\n cat <<EOF${WRITES}\n} | sh`,
  `x=$(\n cat <<EOF${WRITES}\n); eval "$x"`,
  `x=$(cat <<EOF${WRITES}\n); bash -c "$x"`,
  `x="$(cat <<EOF${WRITES}\n)"; echo "$x" | sh`,
];

const WRITE_SHAPED_TEXT_IN_AN_UNREAD_COMMAND = [
  'gh pr create --title "x" --body "$(cat <<\'EOF\'\n> quote /api/x\ntouch /etc/x\nEOF\n)"',
  'zsh -lc "git commit -m \\"\\$(cat <<\'EOF\'\nMove a -> /etc/x\nEOF\n)\\""',
  'gh pr create --body "$(\n  cat <<\'EOF\'\n> /api/x\nEOF\n)"',
  "cat <<'EOF' || bash\ntouch /etc/x\nEOF",
];

const DELETE_SHAPED_TEXT_IN_AN_UNREAD_COMMAND = [
  'git commit -m "$(cat <<\'EOF\'\nMove a -> /etc/x\n\nrm /etc/x is `gone`\nEOF\n)"',
  'git commit -m "$(\ncat <<\'EOF\'\nMove a -> /etc/x\nrm /etc/x\nEOF\n)"',
];

const PLAIN_TEXT_IN_AN_UNREAD_COMMAND = [
  'git commit -m "$(cat <<\'EOF\'\nMoved the notes to /etc/x and ~/notes\n\nSee /etc/x\nEOF\n)"',
  'gh pr create --title "x" --body "$(cat <<\'EOF\'\nThe file at /etc/x is `gone`\nEOF\n)"',
  'zsh -lc "git commit -m \\"\\$(cat <<\'EOF\'\nNotes live in ~/notes now\nEOF\n)\\""',
  'git commit -m "$(\ncat <<\'EOF\'\nNotes live in /etc/x now\nEOF\n)"',
  'gh pr create --body "$(\n  cat <<\'EOF\'\nSee /api/x and ~/notes\nEOF\n)"',
  'git commit -m "moved to /etc/x on $(date)"',
  'echo "see ~/notes $(date)"',
];

const DATA_ON_LATER_LINES = [
  'sh <<< "echo hi \\> /etc/x"',
  `printf '%s' "sh <<< 'touch /etc/x'"`,
  "cat <<'EOF'\nsh <<< 'touch /etc/x'\nEOF",
  `(cd src && ls)\ncat > notes.txt <<EOF${WRITES}`,
  `f() {\n echo hi\n}\ncat > notes.txt <<EOF${WRITES}`,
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

  it.each(SHELL_STDIN)('asks by name when the shell takes it as input: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(KNOWN);
  });
});

describe('a double-quoted here-string continued across lines', () => {
  it('is read whole, without the escaped line break', () => {
    const [found] = [...'sh <<< "echo\\\n hi" && ls'.matchAll(HERESTRING)];
    expect(hereStringText(found!)).toBe('echo hi');
  });
});

describe('here-text whose receiver is not a known data program', () => {
  it.each(SHELL_BY_ANOTHER_NAME)('is read as a script: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(KNOWN);
  });

  it.each(PASSED_ON_TO_A_SHELL)('asks when it may reach a shell: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, command)).toMatchObject({ verdict: 'ask', outsideWrite: true });
    }
  });

  it('follows the mode when the script names no path Spark can read outside', async () => {
    const command = `cat <<'EOF' | bash\npython3 "$(pwd)/build.py" ~/data > out.txt\nEOF`;
    expect(await decided('auto', command)).toEqual(UNPLACED);
    expect(await decided('full_access', command)).toEqual({ verdict: 'allow', by: 'level' });
  });

  it.each(OPENED_ON_AN_EARLIER_LINE)('asks inside an open construct: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(KNOWN);
  });
});

describe('here-text fed to a data program', () => {
  it.each([...DATA, ...MORE_DATA, ...DATA_ON_LATER_LINES, ...PLAIN_TEXT_IN_AN_UNREAD_COMMAND])(
    'is data and is not read for redirects: %s',
    async (command) => {
      for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(RUNS);
    },
  );
});

describe('text shaped like a write outside, in a command Spark cannot read whole', () => {
  it.each(WRITE_SHAPED_TEXT_IN_AN_UNREAD_COMMAND)('asks by name: %s', async (command) => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, command);
      expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
      expect(decision).toHaveProperty('reason', expect.stringMatching(/\/etc\/x|\/api\/x/));
    }
  });
});

describe('text shaped like a delete outside, in a command Spark cannot read whole', () => {
  it.each(DELETE_SHAPED_TEXT_IN_AN_UNREAD_COMMAND)('asks as a delete: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, command)).toEqual({
        verdict: 'ask',
        reason: 'This deletes /etc/x, which is outside the camp folders',
      });
    }
  });
});

describe('a cloud delete beside a write Spark cannot place', () => {
  const mixed = `${CLOUD_DELETE}; ruby "$(pwd)/gen.rb" /srv/data > out.txt`;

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
