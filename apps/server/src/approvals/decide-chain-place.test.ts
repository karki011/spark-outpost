import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { NO_RUN_RULES, decide, type ApprovalRequest } from './decide.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const POSTURES = ['auto', 'full_access'] as const;
const FOLLOWS_MODE = { verdict: 'allow', by: 'level' };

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

describe('a directory change the next command runs only after', () => {
  it.each([
    'cd sub && make && cd .. && touch done',
    'cd sub && make && cd .. && rm -rf build',
    'cd sub && echo hi > log.txt && cd ..',
    'cd sub; make > build.log 2>&1; cd ..',
    'cd /etc; cd /work/app && rm x',
    'cd /etc && cd /work/app && rm x && touch y',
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
    'true || cd /work/app && rm x',
    'true || false || cd /work/app && rm x',
    'true || true && cd /work/app && rm x',
    'true || (true) && cd /work/app && rm x',
    'cd /work/app 2>/dev/null && rm x',
    'cd >/work/app && rm x',
    'cd 2>/work/app && rm x',
    'cd 2> /work/app && rm x',
    'cd /work/app /etc && rm x',
    'cd -P /work/app && rm x',
    'cd -- /work/app && rm x',
    'cd /work/a* && rm x',
    'cd /work/{app,x} && rm x',
    'pushd /work/app && rm x',
    'pushd -n /work/app && rm x',
    'pushd /work/app && popd && rm x',
    'builtin cd /work/app && rm x',
    'command cd /work/app && rm x',
    'cd(){ :; }; cd /work/app && rm x',
    'cd () { :; }; cd /work/app && rm x',
    'function cd { :; }; cd /work/app && rm x',
    'alias cd=true; cd /work/app && rm x',
    'enable -n cd; cd /work/app && rm x',
    'shopt -s cdable_vars; cd /work/app && rm x',
    'trap "cd /etc" DEBUG; cd /work/app && rm x',
  ])('is not taken for granted after cd /etc; %s', async (rest) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(`cd /etc; ${rest}`))).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining('/etc/x'),
      });
    }
  });

  it.each([
    'cd >sub /etc && rm x',
    'cd 2>sub /etc && rm x',
    'cd 2> sub /etc && rm x',
    'cd > log /etc; rm x',
    'true || cd sub && cd /etc && rm x',
  ])('reads the operand of cd past its redirects: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining('/etc/x'),
      });
    }
  });

  it.each([
    'builtin cd /etc && rm x',
    'builtin cd /etc; rm x',
    'builtin pushd /etc; rm x',
    'builtin eval "cd /etc"; rm x',
    'chdir /etc && rm x',
    'chdir /etc; rm x',
  ])('follows a directory change by another name: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject({
        verdict: 'ask',
        reason: expect.stringContaining('/etc/x'),
      });
    }
  });

  it.each([
    'export CDPATH=/etc; cd sub && rm x',
    'CDPATH=/etc; cd sub && rm x',
    'cdpath=(/etc); cd sub && rm x',
    'CDPATH=/etc; cd sub; rm x',
  ])('does not know where a searched cd lands: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject({ verdict: 'ask' });
    }
  });

  it.each([
    'CDPATH=/etc; cd ./sub && rm x',
    'CDPATH=/etc; cd ../app && rm x',
    'CDPATH=/etc; cd /work/app && rm x',
  ])('knows where a cd that is not searched lands: %s', async (command) => {
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toEqual(FOLLOWS_MODE);
    }
  });

  it('starts a script past the cap in every directory its caller is ever in', async () => {
    const fed = Array.from({ length: 33 }, () => "bash <<< 'rm x'").join('\n');
    const command = `cd /etc\n${fed}\ncd /work/app && true`;
    for (const posture of POSTURES) {
      expect(await decided(posture, request(command))).toMatchObject({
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
