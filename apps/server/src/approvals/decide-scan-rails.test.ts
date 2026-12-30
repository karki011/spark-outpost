import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;

const REPO = '/Users/me/repo';
const LISTED = [{ path: REPO, ignore: ['config/private.txt'] }];
const SECRET_RULE = (list: 'ask' | 'deny') => ({
  ...NO_SPARK_RULES,
  user: { ...NO_RULE_LISTS, [list]: ['SecretFile(edit)'] },
});

function request(
  command: string,
  roots = [{ path: ROOT, ignore: [] as string[] }],
): ApprovalRequest {
  return {
    toolCallId: 't1',
    rpcId: null,
    kind: 'execute',
    toolKind: 'execute',
    title: 'run',
    command,
    cwd: roots[0]!.path,
    paths: [],
    diffs: [],
    options: [],
    roots,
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

describe('a path whose last part is a program name, in text Spark cannot read', () => {
  it.each([
    ["echo 'rm /home/me/touch' | sh", '/home/me/touch'],
    ["echo 'rm /etc/cp /etc/mv' | sh", '/etc/cp, /etc/mv'],
    ["echo 'rm -rf /srv/install' | sh", '/srv/install'],
  ])('is still what the delete before it names: %s', async (command, named) => {
    const asked = {
      verdict: 'ask',
      reason: `This deletes ${named}, which is outside the camp folders`,
    };
    for (const posture of POSTURES) expect(await decided(posture, command)).toEqual(asked);
    expect(await decided('full_access', command, true)).toEqual(asked);
  });

  it('is still what the write before it names', async () => {
    for (const posture of POSTURES) {
      expect(await decided(posture, "echo 'touch /etc/rm' | sh")).toMatchObject({
        verdict: 'ask',
        reason: 'This changes /etc/rm, which is outside the camp folders',
      });
    }
  });
});

describe('the camp folder after --, where mv reads no options', () => {
  it.each(['mv -- -t /work/app /tmp/x', "echo 'mv -- -t /work/app /tmp/x' | sh"])(
    'is a source that moves away: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, command)).toMatchObject({
          verdict: 'ask',
          reason: 'This changes /work/app, which is outside the camp folders',
        });
      }
    },
  );

  it.each(['mv -- -t /tmp/x /work/app', "echo 'mv -- -t /tmp/x /work/app' | sh"])(
    'is the folder things move into when it comes last: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, command)).toEqual({ verdict: 'allow', by: 'level' });
      }
    },
  );
});

describe('a file .sparkignore lists by its path in the camp, in text Spark cannot read', () => {
  const secret = async (command: string, list: 'ask' | 'deny') =>
    decide('full_access', request(command, LISTED), NO_RUN_RULES, [], {
      files: NO_FILES,
      shell: await parseShell(command),
      browserData: null,
      sparkRules: { rules: SECRET_RULE(list), once: [] },
    });

  it.each([
    "echo 'rm $HOME/repo/config/private.txt' | sh",
    "echo 'rm ${HOME}/repo/config/private.txt' | sh",
    "echo 'rm ${PWD}/config/private.txt' | sh",
    "echo 'rm ~/repo/config/private.txt' | sh",
    "echo 'rm config/private.txt' | sh",
    "echo 'touch $HOME/repo/config/private.txt' | sh",
    "echo 'mv $HOME/repo/config/private.txt /tmp/p' | sh",
    "echo 'echo x > $HOME/repo/config/private.txt' | sh",
    "cd config; echo 'rm private.txt' | sh",
  ])('asks or refuses as the SecretFile rule says: %s', async (command) => {
    expect(await secret(command, 'ask')).toMatchObject({
      verdict: 'ask',
      secretFiles: ['config/private.txt'],
    });
    expect(await secret(command, 'deny')).toMatchObject({ verdict: 'reject' });
  });

  it('follows the agent mode for a file beside it', async () => {
    const command = "echo 'rm $HOME/repo/config/public.txt' | sh";
    for (const list of ['ask', 'deny'] as const) {
      expect(await secret(command, list)).toEqual({ verdict: 'allow', by: 'level' });
    }
  });
});
