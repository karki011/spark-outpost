import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { RECOMMENDED_RULES, userRules } from '../spark-rules/recommended.ts';
import type { SparkRuleSet } from '../spark-rules/resolve.ts';
import { ASK_RUN_REASON } from './ask-run.ts';
import { HIDDEN_FILES_REASON } from './camp-file-commands.ts';
import {
  NO_RUN_RULES,
  RUN_REJECTED_REASON,
  decide,
  type ApprovalRequest,
  type DecideOptions,
} from './decide.ts';
import type { FileLister } from './file-lister.ts';
import { parseShell } from './shell-parse.ts';

const ROOT = '/work/app';
const files: FileLister = {
  glob: () => [],
  walk: () => [],
  script: () => null,
  hidden: () => false,
  tree: () => [],
};

function run(command: string): ApprovalRequest {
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
  };
}

async function decided(
  posture: ModePosture,
  command: string,
  rules: SparkRuleSet = userRules('{}'),
  extra: DecideOptions = {},
) {
  const shell = await parseShell(command);
  const options = { shell, files, browserData: null, sparkRules: { rules, once: [] }, ...extra };
  return decide(posture, run(command), NO_RUN_RULES, [], options);
}

const ALLOWED = ['chmod +x scripts/a.sh', 'mkdir -p src/new && touch src/new/x.ts', 'mv a.ts b.ts'];

describe('decide() for a command that only changes camp files in Accept edits', () => {
  it.each(ALLOWED)('runs %s without a card, as a file edit would', async (command) => {
    for (const rules of [userRules('{}'), RECOMMENDED_RULES]) {
      expect(await decided('edits', command, rules)).toEqual({ verdict: 'allow', by: 'level' });
    }
  });

  it.each(ALLOWED)('still asks for %s in Manual', async (command) => {
    expect(await decided('asks', command)).toEqual({ verdict: 'ask', reason: null });
  });

  it.each(['rm src/x.ts', 'chmod +x $F', 'chmod u+s bin/run', 'npm install', 'ln -s a b'])(
    'still asks for %s',
    async (command) => {
      expect(await decided('edits', command)).toEqual({ verdict: 'ask', reason: null });
    },
  );

  it('asks with the outside-camp card for a copy out of the camp', async () => {
    expect(await decided('edits', 'cp a ../outside')).toMatchObject({
      verdict: 'ask',
      outsideWrite: true,
    });
  });

  it('keeps asking for git hooks and instruction files under any rules', async () => {
    for (const rules of [userRules('{}'), RECOMMENDED_RULES]) {
      for (const command of ['chmod +x .git/hooks/pre-commit', 'mkdir .claude/x', 'touch .env']) {
        expect((await decided('edits', command, rules)).verdict).not.toBe('allow');
      }
    }
  });

  it('keeps a rule that denies a secret file change', async () => {
    const rules = userRules('{"permissions":{"deny":["SecretFile(edit)"]}}');
    expect((await decided('edits', 'cp notes.txt .env', rules)).verdict).toBe('reject');
  });

  it('refuses it the way the run refuses edits', async () => {
    const shell = await parseShell('mkdir x');
    const options = {
      shell,
      files,
      browserData: null,
      sparkRules: { rules: userRules('{}'), once: [] },
    };
    const rejectEdits = { allow: [], reject: [{ kind: 'edit' as const }] };
    expect(decide('edits', run('mkdir x'), rejectEdits, [], options)).toEqual({
      verdict: 'reject',
      reason: RUN_REJECTED_REASON,
    });
  });

  it('still refuses a file command in an Ask turn', async () => {
    expect(await decided('edits', 'mkdir x', userRules('{}'), { askRun: true })).toEqual({
      verdict: 'reject',
      reason: ASK_RUN_REASON,
    });
  });

  it('runs a camp file command the agent asked about only with its generic line', async () => {
    const plainly = { agentAsks: true, agentAsksPlainly: true };
    for (const command of ALLOWED) {
      expect(await decided('edits', command, userRules('{}'), plainly)).toEqual({
        verdict: 'allow',
        by: 'level',
      });
    }
    expect((await decided('edits', 'rm notes.txt', userRules('{}'), plainly)).verdict).toBe('ask');
    expect((await decided('asks', 'mkdir x', userRules('{}'), plainly)).verdict).toBe('ask');
  });

  it('asks with a reason for a camp file command that reaches node_modules or a link', async () => {
    const shell = await parseShell('cp -r web out');
    const hiding: FileLister = { ...files, hidden: (target) => target === `${ROOT}/web` };
    const options = { shell, files: hiding, sparkRules: { rules: userRules('{}'), once: [] } };
    for (const agentAsks of [false, true]) {
      const asked = { ...options, agentAsks };
      expect(await decide('edits', run('cp -r web out'), NO_RUN_RULES, [], asked)).toEqual({
        verdict: 'ask',
        reason: HIDDEN_FILES_REASON,
      });
    }
  });

  it('refuses a hidden-file command as it refuses the edit, when the run rejects edits', async () => {
    const shell = await parseShell('cp -r web out');
    const hiding: FileLister = { ...files, hidden: (target) => target === `${ROOT}/web` };
    const options = { shell, files: hiding, sparkRules: { rules: userRules('{}'), once: [] } };
    const rejecting = { allow: [], reject: [{ kind: 'edit' as const }] };
    for (const agentAsks of [false, true]) {
      const asked = { ...options, agentAsks };
      const decided = await decide('edits', run('cp -r web out'), rejecting, [], asked);
      expect(decided.verdict).toBe('reject');
    }
  });

  it('leaves a command the agent asked about with its own reason to the card', async () => {
    expect(await decided('edits', 'mkdir x', userRules('{}'), { agentAsks: true })).toEqual({
      verdict: 'ask',
      reason: null,
    });
  });
});
