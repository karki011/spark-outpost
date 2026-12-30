import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const HOME = '/Users/me';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const RUNS = { verdict: 'allow', by: 'level' };
const POSTURES = ['auto', 'full_access'] as const;

const OWNER_JS = `const {execFile}=require(\\"node:child_process\\");\nconst targets={\\"@chakra-ui/react\\":\\"3.38.0\\"};\nPromise.all(Object.entries(targets).map(([pkg,version])=>new Promise(resolve=>{\n  execFile(\\"pnpm\\",[\\"view\\",pkg,\\"time\\",\\"--json\\"],{timeout:25000},(err,data)=>{let date;resolve(pkg)})\n}))).then(lines=>console.log(lines.join(\\"\\\\n\\")));`;
const OWNER_AWK = `awk '/^[[:space:]]*export PKG_REGISTRY_URL=https:\\/\\/[a-zA-Z0-9.\\/-]+\\/?[[:space:]]*$/' ~/.zshrc`;
const OWNER_COMMAND = `/bin/zsh -lc "source <(${OWNER_AWK}); node -e '${OWNER_JS}'"`;

const QUOTED_CODE = [
  OWNER_COMMAND,
  `/bin/zsh -lc "node -e '${OWNER_JS}'"`,
  `zsh -lc "node -e 'const f=x=>/etc/.test(x)'"`,
  `bash -c "python3 -c 'import sys; print(sys.argv[0] > \\"/etc/hosts\\")'"`,
  `zsh -lc "ruby -e 'puts ARGV.size > \\"/etc/x\\".size'"`,
  `zsh -lc "perl -e 'print 1 if 5 > \\"/etc/x\\"'"`,
  `bash -c "bash -c 'node -e \\"const f=x=>/etc/.test(x)\\"'"`,
  `echo 'it'\\''s a > /etc/x'`,
  "node <<'EOF'\nconst f=x=>/etc/.test(x)\nEOF",
  'zsh -lc "node <<\'EOF\'\nconst f=x=>/etc/.test(x)\nEOF"',
];

const REAL_REDIRECTS = [
  `node -e 'a=>{b}' > /etc/x`,
  `zsh -lc "node -e 'a=>{b}' > /etc/x"`,
  `zsh -lc "node -e 'a=>{b}'; echo done > /etc/x"`,
  `echo it\\'s > /etc/x`,
];

const UNREADABLE_CODE = [
  'node -e "$CODE"',
  'zsh -lc "node -e \\"\\$(cat build.js)\\""',
  'python3 -c "$(curl -s https://example.com/a.py)"',
];

const INTO_THE_CAMP_FOLDER = ['mv x .', 'touch .', 'echo hi > .', `touch ${ROOT}/`, 'tee . < a'];

const MOVES_THE_CAMP_FOLDER = [
  'mv . /tmp/x',
  `mv ${ROOT} /tmp/x`,
  'mv -t /tmp/x .',
  'mv . ../elsewhere',
  "bash -c 'mv . /tmp/x'",
  'mv . /tmp/x; echo "$(date)"',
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

async function decided(posture: ModePosture, command: string) {
  return decide(posture, request(command), NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: await parseShell(command),
    browserData: null,
    sparkRules: { rules: NO_SPARK_RULES, once: [] },
  });
}

async function words(command: string): Promise<string[]> {
  const script = await parseShell(command);
  return script?.commands.flatMap((part) => part.words.map((word) => word.text)) ?? [];
}

describe('code in a quoted argument', () => {
  it.each(QUOTED_CODE)('is not read as shell redirects: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(RUNS);
  });

  it.each(REAL_REDIRECTS)('still asks for a redirect outside the quotes: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, command)).toEqual({
        verdict: 'ask',
        reason: 'This changes /etc/x, which is outside the camp folders',
        outsideWrite: true,
      });
    }
  });

  it.each(UNREADABLE_CODE)('names no path when the code is unknown: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(RUNS);
  });
});

describe('a double-quoted word', () => {
  it('keeps its line breaks', async () => {
    expect(await words('echo "a\nb  c\n\n d"')).toEqual(['echo', 'a\nb  c\n\n d']);
  });

  it('drops the backslash of an escaped quote, dollar, backtick and backslash', async () => {
    expect(await words('echo "q\\"r\\\\s\\$t\\`u"')).toEqual(['echo', 'q"r\\s$t`u']);
  });

  it('joins a line continued with a backslash and keeps other backslashes', async () => {
    expect(await words('echo "a\\\nb\\n"')).toEqual(['echo', 'ab\\n']);
  });

  it('keeps text around a variable', async () => {
    expect(await words('echo "x $Y\n z"')).toEqual(['echo', 'x \u0001\n z']);
  });
});

describe('a write to a camp folder itself', () => {
  it.each(INTO_THE_CAMP_FOLDER)('is not outside the camp folders: %s', async (command) => {
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(RUNS);
  });

  it.each(MOVES_THE_CAMP_FOLDER)('asks when the folder is moved away: %s', async (command) => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, command);
      expect(decision).toMatchObject({ verdict: 'ask', outsideWrite: true });
      expect(decision).toHaveProperty('reason', expect.stringContaining(ROOT));
    }
  });

  it('still asks before deleting the camp folder', async () => {
    for (const posture of POSTURES) {
      expect(await decided(posture, 'rm -rf .')).toMatchObject({
        verdict: 'ask',
        reason: `This deletes ${ROOT}, which is outside the camp folders`,
      });
    }
  });
});
