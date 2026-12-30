import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { RECOMMENDED_RULES, userRules } from '../spark-rules/recommended.ts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { decide, NO_RUN_RULES, type ApprovalRequest } from './decide.ts';
import type { FileLister } from './file-lister.ts';

const ROOT = '/work/app/.spark/worktrees/chat-1';
const CLI = '/Users/me/.local/bin/slackcli';
const files: FileLister = { glob: () => [], walk: () => [], script: () => null };

function verdict(command: string, posture: ModePosture, rules: SparkRuleSet = RECOMMENDED_RULES) {
  const asked: ApprovalRequest = {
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
  return decide(posture, asked, NO_RUN_RULES, [], {
    changesProject: true,
    files,
    browserData: '/Users/me/Library/Application Support/Spark Outpost',
    sparkRules: { rules, once: [] },
    publish: {
      grant: { level: 'hands-off', requested: false },
      task: { branch: 'spark/x', protectedBranches: ['main'] },
    },
  }).verdict;
}

const READS = [
  `${CLI} conversations unread --json`,
  `${CLI} conversations read C123 --limit 50 --json --fields ts,user,text`,
  `${CLI} search messages "outage" --json --fields ts,user,text,channel.name,permalink`,
  `${CLI} auth list --json`,
  `${CLI} --workspace Acme users list --json --limit 20`,
  'slackcli conversations list --json',
];

describe('slackcli under the recommended rules, through the whole gate', () => {
  it.each(READS)('lets an Auto or Bypass agent read without a card: %s', (command) => {
    expect(verdict(command, 'auto')).toBe('allow');
    expect(verdict(command, 'full_access')).toBe('allow');
  });

  it('asks before a send in every mode and never refuses it', () => {
    const send = `${CLI} messages send --recipient-id C1 --message "Deploy is done"`;
    for (const posture of ['asks', 'auto', 'full_access'] as const) {
      expect(verdict(send, posture)).toBe('ask');
    }
  });

  it('refuses a sign-in change in every mode', () => {
    for (const posture of ['asks', 'auto', 'full_access'] as const) {
      expect(verdict(`${CLI} auth logout`, posture)).toBe('reject');
    }
  });

  it('refuses a sign-in change run from a heredoc', () => {
    for (const posture of ['asks', 'auto', 'full_access'] as const) {
      expect(verdict(`cat <<EOF\n$(${CLI} auth logout)\nEOF`, posture), posture).toBe('reject');
      const nested = `cat <<EOF\n$(${CLI} auth logout$(printf ''))\nEOF`;
      expect(verdict(nested, posture), posture).toBe('reject');
    }
  });

  it('refuses a send that also writes where a rule denies it', () => {
    const denying = userRules(JSON.stringify({ permissions: { deny: ['WriteOutside'] } }));
    const send = `${CLI} messages send --recipient-id=C1 --message=Hi`;
    expect(verdict(`${send}; echo bad > /Users/me/outside.txt`, 'auto', denying)).toBe('reject');
    expect(verdict(send, 'auto', denying)).toBe('allow');
  });
});

describe('slackcli with no rules file, through the whole gate', () => {
  const send = `${CLI} messages send --recipient-id C1 --message "Deploy is done"`;

  it('sends without a card in Auto and Bypass and asks in Manual', () => {
    expect(verdict(send, 'auto', NO_SPARK_RULES)).toBe('allow');
    expect(verdict(send, 'full_access', NO_SPARK_RULES)).toBe('allow');
    expect(verdict(send, 'asks', NO_SPARK_RULES)).toBe('ask');
  });

  it('still asks before a sign-in change in every mode', () => {
    for (const posture of ['asks', 'auto', 'full_access'] as const) {
      expect(verdict(`${CLI} auth logout`, posture, NO_SPARK_RULES)).toBe('ask');
    }
  });

  it('asks in every mode once a rule says ask', () => {
    const asking = userRules(JSON.stringify({ permissions: { ask: ['Slackcli(write)'] } }));
    expect(verdict(send, 'full_access', asking)).toBe('ask');
  });
});
