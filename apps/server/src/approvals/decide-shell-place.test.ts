import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;
const FOLLOWS_MODE = { verdict: 'allow', by: 'level' };
const GENERIC_DELETE = { verdict: 'ask', reason: 'Deleting outside the repo always asks' };
const GENERIC_WRITE = {
  verdict: 'ask',
  reason: 'Spark could not tell where this command writes, so it asks',
};

const deletes = (named: string) => ({
  verdict: 'ask',
  reason: `This deletes ${named}, which is outside the camp folders`,
});

const changes = (named: string) => ({
  verdict: 'ask',
  reason: `This changes ${named}, which is outside the camp folders`,
});

function request(command: string, cwd = ROOT): ApprovalRequest {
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
    roots: [{ path: ROOT, ignore: [] }],
    home: '/Users/me',
  };
}

async function decided(posture: ModePosture, asked: ApprovalRequest, outsideWriteGrant = false) {
  return decide(posture, asked, NO_RUN_RULES, [], {
    files: NO_FILES,
    shell: asked.command ? await parseShell(asked.command) : null,
    browserData: null,
    sparkRules: { rules: NO_SPARK_RULES, once: [] },
    outsideWriteGrant,
  });
}

describe('a directory change inside a substitution', () => {
  it('counts for the raw scan, which cannot tell which shell a word belongs to', async () => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request('echo "$(cd /etc; pwd)"; rm local.txt'));
      expect(decision).toEqual(deletes('/etc/local.txt'));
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

describe('text fed to a shell that has its own script', () => {
  it.each([
    "bash -c '. /dev/stdin; rm x' <<< 'cd /etc'",
    "bash -c 'source /dev/stdin; rm x' <<< 'cd /etc'",
    "bash -c '. /dev/stdin\nrm x' <<EOF\ncd /etc\nEOF\n",
    "sudo bash -c '. /dev/stdin; rm x' <<< 'cd /etc'",
    `bash -c "bash -c '. /dev/stdin; rm x'" <<< 'cd /etc'`,
    "bash -c 'cd sub; . /dev/stdin; rm x' <<< 'cd /etc'",
  ])("may change that shell's directory wherever it is sourced: %s", async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining('/etc/x'),
      });
    }
    expect(await decided('full_access', request(command), true)).toMatchObject({ verdict: 'ask' });
  });

  it.each([
    ["bash -c '. /dev/stdin; touch x' <<< 'cd /etc'", '/etc/x'],
    ["bash -c '. /dev/stdin; mv a x' <<< 'cd /etc'", '/etc/a, /etc/x'],
  ])('asks about a write the same way: %s', async (command, named) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject(changes(named));
    }
  });

  it.each([
    "bash -c 'cd /srv; . /dev/stdin; rm x' <<< 'cd sub'",
    "bash -c '. /dev/stdin; cd sub; rm x' <<< 'cd /srv'",
  ])(
    'joins its directory to the ones the script changes to, in either order: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command))).toMatchObject({
          verdict: 'ask',
          reason: expect.stringContaining('/srv/sub/x'),
        });
      }
    },
  );

  it('follows the agent mode while every such directory is in the camp', async () => {
    const command = "bash -c 'cd sub; . /dev/stdin; rm x' <<< 'cd deeper'";
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(FOLLOWS_MODE);
    }
  });

  it('does not move the shell that started it', async () => {
    const command = "bash -c '. /dev/stdin' <<< 'cd /etc'; rm x";
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(FOLLOWS_MODE);
    }
  });
});

describe('more fed scripts than Spark places one by one', () => {
  const sourced = (count: number, dir: string) =>
    `source /dev/stdin <<< 'cd ${dir}'\n`.repeat(count);

  it.each([1, 32])('places a delete after %i of them', async (count) => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request(`${sourced(count, '/etc')}rm x`));
      expect(decision).toEqual(deletes('/etc/x'));
    }
  });

  it.each([33, 34, 100])('no longer knows the directory after %i of them', async (count) => {
    for (const posture of POSTURES) {
      for (const dir of ['/etc', '/work/app/sub']) {
        const decision = await decided(posture, request(`${sourced(count, dir)}rm x`));
        expect(decision).toEqual(GENERIC_DELETE);
      }
    }
  });

  it.each([1, 32, 33, 100])('still asks about a write after %i of them', async (count) => {
    for (const posture of POSTURES) {
      const decision = await decided(posture, request(`${sourced(count, '/etc')}touch x`));
      expect(decision).toMatchObject(changes('/etc/x'));
    }
  });

  it('asks about a delete before them too, once it no longer knows their order', async () => {
    expect(await decided('full_access', request(`rm x\n${sourced(32, '/etc')}`))).toEqual(
      FOLLOWS_MODE,
    );
    expect(await decided('full_access', request(`rm x\n${sourced(33, '/etc')}`))).toEqual(
      GENERIC_DELETE,
    );
  });

  it('keeps the directory when none of them changes it', async () => {
    const fed = "python3 <<< 'print(1)'\n".repeat(40);
    expect(await decided('full_access', request(`${fed}rm x`))).toEqual(FOLLOWS_MODE);
  });
});

describe('a write shape in text Spark cannot read, after a directory change', () => {
  it.each([
    "cd /etc; echo 'rm x' | sh",
    "cd /etc; echo 'rm x' | sh; cd /work/app",
    "echo 'rm x' | sh; cd /etc",
    "pushd /etc; echo 'rm x' | sh; popd",
    "(cd /etc; echo 'rm x' | sh)",
    `echo "$(cd /etc; echo 'rm x' | sh)"`,
    "echo 'cd /etc; rm x' | sh",
    "echo 'cd /etc && rm -rf ./x' | sh",
    `echo "bash <<< 'cd /etc; rm x'" | sh`,
  ])('places a delete in every directory the command names: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(deletes('/etc/x'));
    }
    expect(await decided('full_access', request(command), true)).toEqual(deletes('/etc/x'));
  });

  it.each([
    ["cd /etc; echo 'touch x' | sh", '/etc/x'],
    ["cd /etc; echo 'touch x' | sh; cd /work/app", '/etc/x'],
    ["cd /etc && echo 'touch x' | sh && cd -", '/etc/x'],
    ["cd /etc; echo 'echo hi > x' | sh", '/etc/x'],
    ["echo 'cd /etc; touch x' | sh", '/etc/x'],
    ["cd /etc; echo 'mv a x' | sh", '/etc/a, /etc/x'],
  ])('places a write the same way: %s', async (command, named) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject(changes(named));
    }
    expect(await decided('full_access', request(command), true)).toEqual(FOLLOWS_MODE);
  });

  it.each([
    "cd sub && echo 'rm x' | sh",
    "cd sub && echo 'touch x' | sh",
    "cd sub; echo 'mv a x' | sh",
    "echo 'cd sub && rm -rf build' | sh",
    'cd sub; echo "$(date)"; rm x',
  ])('follows the agent mode while every directory is in the camp: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(FOLLOWS_MODE);
    }
  });

  it.each([
    `cd "$D"; echo 'rm x' | sh`,
    "cd -; echo 'rm x' | sh",
    `echo 'cd "$D"; rm x' | sh`,
    `echo 'rm -rf "$V/x"' | sh`,
    "echo 'rm -rf $V' | sh",
  ])('asks about a delete it cannot place: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(GENERIC_DELETE);
    }
    expect(await decided('full_access', request(command), true)).toEqual(GENERIC_DELETE);
  });

  it.each([`cd "$D"; echo 'touch x' | sh`, `cd "$D"; touch x`, 'cd -; echo hi > x'])(
    'treats a write it cannot place as a write to an unknown place: %s',
    async (command) => {
      expect(await decided('auto', request(command))).toMatchObject(GENERIC_WRITE);
      expect(await decided('full_access', request(command))).toEqual(FOLLOWS_MODE);
    },
  );
});

describe('the camp folder moved after a directory change', () => {
  const SUB = '/work/app/sub';

  it.each([
    'cd .. && mv "$PWD" /tmp/x',
    'cd .. && mv ${PWD} /tmp/x',
    'cd .. && mv . /tmp/x',
    'cd /work/app; mv . /tmp/x',
    'cd ..; echo "$(date)"; mv . /tmp/x',
    "cd ..; echo 'mv . /tmp/x' | sh",
    "echo 'cd ..; mv . /tmp/x' | sh",
  ])('asks about the camp folder: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command, SUB))).toMatchObject(changes('/work/app'));
    }
    expect(await decided('full_access', request(command, SUB), true)).toEqual(FOLLOWS_MODE);
  });

  it.each(['cd ..; rm -rf .', 'cd ../..; rm -rf app', "cd ..; echo 'rm -rf .' | sh"])(
    'asks about the camp folder deleted: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command, SUB))).toMatchObject({
          verdict: 'ask',
          reason: expect.stringContaining('This deletes'),
        });
      }
    },
  );

  it.each(['mv . /tmp/x', 'cd .. && mv sub /tmp/x', 'mv "$PWD" /tmp/x'])(
    'follows the agent mode when a folder inside the camp moves: %s',
    async (command) => {
      for (const posture of POSTURES) {
        expect(await decided(posture, request(command, SUB))).toEqual(FOLLOWS_MODE);
      }
    },
  );
});

describe('a directory change the next command runs only after', () => {
  it.each([
    'cd sub && make && cd .. && touch done',
    'cd sub && make && cd .. && rm -rf build',
    'cd sub && echo hi > log.txt && cd ..',
    'cd sub; make > build.log 2>&1; cd ..',
    'cd /etc; cd /work/app && rm x',
    'cd /etc && cd /work/app && rm x && touch y',
    'cd /etc; cd /work/app 2>/dev/null && rm x',
    'cd /etc; eval "cd /work/app && true" && rm x',
    'cd /etc; echo hi # note\ncd /work/app && rm x',
  ])('is where that command runs: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(FOLLOWS_MODE);
    }
  });

  it.each([
    'cd /work/app; rm x',
    '( cd /work/app ) && rm x',
    '( cd /work/app && true ) && rm x',
    '{ cd /work/app && true; } && rm x',
    'cd /work/app || true && rm x',
    'cd /work/app && true || rm x',
    'cd /work/app && true; rm x',
    'true | cd /work/app && rm x',
    'cd /work/app | true && rm x',
    'cd /work/app &\nrm x',
    'cd /work/app &&\nrm x',
    '! cd /work/app && rm x',
    'time cd /work/app && rm x',
    'X=1 cd /work/app && rm x',
    'if cd /work/app && true; then rm x; fi',
    'case a in a) cd /work/app && true;; esac && rm x',
    'eval "cd /work/app" && rm x',
    'eval "cd /work/app && true; true" && rm x',
    'bash -c "cd /work/app" && rm x',
    'cd /work/app && (rm x)',
    'echo $(cd /work/app && pwd) && rm x',
    'echo `cd /work/app && true` && rm x',
    'a=(1 2\ncd /work/app && rm x)',
    ': # ;cd /work/app && \\\nrm x',
    'source /dev/stdin <<< "cd /work/app" && rm x',
  ])('is not taken for granted after cd /etc; %s', async (rest) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(`cd /etc; ${rest}`))).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining('/etc/x'),
      });
    }
  });

  it('still counts a failed cd for a command that runs either way', async () => {
    const command = 'cd sub; make; cd ..; touch done';
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject(changes('/work/done'));
    }
  });
});
