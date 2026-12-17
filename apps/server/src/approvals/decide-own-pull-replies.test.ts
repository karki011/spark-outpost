import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import {
  CHAT_PUBLISH_REASON,
  NO_RUN_RULES,
  PUBLISH_FOLLOW_UP_WHY,
  decide,
  type ApprovalRequest,
  type Decision,
} from './decide.ts';
import type { FileLister } from './file-lister.ts';
import { ANOTHER_REPO_COMMENT_REASON, sparkRuleReason, type SparkRuleContext } from './gh-rules.ts';
import type { OwnRepo } from './own-repo.ts';
import { ghRailReason, type PublishGrant, type TaskBranch } from './publish-policy.ts';
import { RECOMMENDED_RULES } from '../spark-rules/recommended.ts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';

const ROOT = '/work/app/.spark/worktrees/chat-1';
const BRANCH = 'spark/fix-dates-1a2b';
const TASK: TaskBranch = { branch: BRANCH, protectedBranches: ['main', 'master'], pull: 12 };
const files: FileLister = { glob: () => [], walk: () => [], script: () => null };
const FOLLOWED: OwnRepo = { host: 'github.com', slug: 'acme/app', branch: BRANCH, pull: 12 };
const NOT_FOLLOWED: OwnRepo = { ...FOLLOWED, pull: null };
const ROUND: PublishGrant = {
  level: 'hands-off',
  requested: false,
  followUp: { workspaceId: 'w1', conversationId: 'c1' },
};
const ORDINARY: PublishGrant = { level: 'hands-off', requested: false };
const FULL_AUTO: PublishGrant = { level: 'full-auto', requested: false };
const GRANTS = [ROUND, ORDINARY, FULL_AUTO];
const POSTURES: readonly ModePosture[] = ['asks', 'edits', 'auto', 'full_access'];

const graphql = (mutation: string) => `gh api graphql -f query='mutation { ${mutation} }'`;
const THREAD_REPLY = graphql(
  'addPullRequestReviewThreadReply(input: {pullRequestReviewThreadId: "PRRT_x", body: "Fixed"}) { comment { id } }',
);
const RESOLVE = graphql('resolveReviewThread(input: {threadId: "PRRT_x"}) { thread { id } }');

const OWN_COMMENTS: readonly (readonly [string, string])[] = [
  ['gh pr comment 12 --body "Fixed in abc123"', 'gh pr comment'],
  ['gh pr comment --body "Fixed in abc123"', 'gh pr comment'],
  [`gh pr comment ${BRANCH} --body "Not changed: the date is UTC"`, 'gh pr comment'],
];

const OWN_API_REPLIES: readonly (readonly [string, string])[] = [
  ['gh api repos/acme/app/pulls/12/comments/55/replies -f body="Fixed in abc123"', 'gh api'],
  ['gh api -X POST repos/{owner}/{repo}/pulls/comments/55/replies -f body=Fixed', 'gh api'],
  ['gh api repos/acme/app/issues/12/comments -f body="Answer: it is UTC"', 'gh api'],
  [THREAD_REPLY, 'gh api'],
  [RESOLVE, 'gh api'],
];

const OWN_REPLIES = [...OWN_COMMENTS, ...OWN_API_REPLIES];
const ANOTHER_PULL = 'gh pr comment 77 --body "@greptile-apps review"';
const NO_RULES: SparkRuleContext = { rules: NO_SPARK_RULES, once: [] };

const ELSEWHERE: readonly (readonly [string, string])[] = [
  ['gh pr comment 12 --hostname ghe.example.com --body "Fixed"', 'gh pr comment'],
  ['GH_REPO=other/repo gh pr comment 12 --body "Fixed"', 'gh pr comment'],
  ['gh pr comment 12 --delete-last --yes', 'gh pr comment'],
  ['gh api repos/acme/app/pulls/77/comments/55/replies -f body=Fixed', 'gh api'],
  ['gh api repos/other/repo/pulls/12/comments/55/replies -f body=Fixed', 'gh api'],
  ['gh api repos/acme/app/issues/77/comments -f body=Fixed', 'gh api'],
  ['gh api graphql --input reply.json', 'gh api'],
];

const RULED: readonly (readonly [string, string])[] = [
  ['gh issue comment 12 --body "Fixed"', 'gh issue comment'],
  [ANOTHER_PULL, 'gh pr comment'],
  ['gh pr review 12 --request-changes --body no', 'gh pr review'],
  ['gh pr review 12 --comment --body "Looks fine"', 'gh pr review'],
  ['gh pr close 12', 'gh pr close'],
  ['gh pr reopen 12', 'gh pr reopen'],
  ['gh pr ready 12', 'gh pr ready'],
];

const NEVER: readonly (readonly [string, string])[] = [
  ['gh pr merge 12 --squash', 'gh pr merge'],
  ['gh pr review 12 --approve', 'gh pr review'],
  ['gh api -X PUT repos/acme/app/pulls/12/merge', 'gh api'],
  ['gh api -X PUT repos/acme/app/pulls/12/reviews/9/dismissals -f message=x', 'gh api'],
  ['gh api -X PATCH repos/acme/app/pulls/12 -f state=closed', 'gh api'],
  ['gh api -X DELETE repos/acme/app/pulls/comments/55', 'gh api'],
  [graphql('mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId }'), 'gh api'],
  [
    graphql(
      'dismissPullRequestReview(input: {pullRequestReviewId: "PRR_x", message: "x"}) { clientMutationId }',
    ),
    'gh api',
  ],
  [graphql('closePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId }'), 'gh api'],
  [
    graphql(
      'resolveReviewThread(input: {threadId: "PRRT_x"}) { thread { id } } mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId }',
    ),
    'gh api',
  ],
];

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

function chatRun(
  posture: ModePosture,
  grant: PublishGrant,
  command: string,
  own: OwnRepo | null,
  sparkRules?: SparkRuleContext,
): Decision {
  return decide(posture, run(command), NO_RUN_RULES, [], {
    changesProject: true,
    files,
    own,
    publish: { grant, task: TASK },
    ...(sparkRules ? { sparkRules } : {}),
  });
}

const basisFor = (posture: ModePosture, grant: PublishGrant) =>
  grant !== ORDINARY || posture === 'auto' || posture === 'full_access';

function refusedByName(
  decision: Decision,
  posture: ModePosture,
  grant: PublishGrant,
  named: string,
) {
  expect(decision).toEqual({
    verdict: 'reject',
    reason: basisFor(posture, grant) ? ghRailReason(named) : CHAT_PUBLISH_REASON,
  });
}

describe("a reply on the chat's own open pull request while follow-up is on", () => {
  it.each(OWN_REPLIES)("follows the agent's mode in a round and outside one: %s", (command) => {
    for (const grant of GRANTS) {
      for (const posture of ['asks', 'edits'] as const) {
        expect(chatRun(posture, grant, command, FOLLOWED), posture).toEqual({
          verdict: 'ask',
          reason: null,
        });
      }
      for (const posture of ['auto', 'full_access'] as const) {
        expect(chatRun(posture, grant, command, FOLLOWED), posture).toEqual({
          verdict: 'allow',
          by: 'level',
        });
      }
    }
  });

  it("is refused in Don't ask like any command that is not pre-approved", () => {
    expect(chatRun('denies', ROUND, OWN_REPLIES[0]![0], FOLLOWED).verdict).toBe('reject');
  });

  it.each(OWN_API_REPLIES)(
    'is refused by name when follow-up is off or asks first: %s',
    (command, named) => {
      for (const own of [NOT_FOLLOWED, null]) {
        for (const grant of GRANTS) {
          for (const posture of POSTURES) {
            refusedByName(chatRun(posture, grant, command, own), posture, grant, named);
          }
        }
      }
    },
  );

  it.each(OWN_COMMENTS)(
    'is a comment like any other when follow-up is off or asks first: %s',
    (command, prefix) => {
      const rule = { group: 'other' as const, prefix };
      for (const own of [NOT_FOLLOWED, null]) {
        for (const grant of GRANTS) {
          for (const posture of POSTURES) {
            expect(chatRun(posture, grant, command, own)).toEqual({
              verdict: 'reject',
              reason: sparkRuleReason(rule),
              sparkRule: rule,
            });
          }
        }
      }
    },
  );
});

describe('a comment on a pull request in the linked repository that the chat did not open', () => {
  const owns = [FOLLOWED, NOT_FOLLOWED, null];

  it("follows the agent's mode when no rule names it, whatever the autonomy level", () => {
    for (const own of owns) {
      for (const grant of GRANTS) {
        for (const posture of ['asks', 'edits'] as const) {
          expect(chatRun(posture, grant, ANOTHER_PULL, own, NO_RULES).verdict).toBe('ask');
        }
        for (const posture of ['auto', 'full_access'] as const) {
          expect(chatRun(posture, grant, ANOTHER_PULL, own, NO_RULES).verdict).toBe('allow');
        }
      }
    }
  });

  it('counts as a send after an untrusted read', () => {
    const tainted = decide('auto', run(ANOTHER_PULL), NO_RUN_RULES, [], {
      changesProject: true,
      files,
      own: FOLLOWED,
      publish: { grant: ORDINARY, task: TASK },
      sparkRules: NO_RULES,
      observed: ['.env'],
    });
    expect(tainted).toHaveProperty('sent');
  });

  it('asks or is refused when a rule says so', () => {
    const ruled = (list: 'ask' | 'deny' | 'allow', id: string): SparkRuleContext => ({
      rules: { ...NO_SPARK_RULES, user: { allow: [], ask: [], deny: [], [list]: [id] } },
      once: [],
    });
    const asked = chatRun('auto', ORDINARY, ANOTHER_PULL, FOLLOWED, ruled('ask', 'Gh(pr comment)'));
    expect(asked.verdict).toBe('ask');
    for (const id of ['Gh(pr comment)', 'Gh(*)']) {
      const denied = chatRun('auto', ORDINARY, ANOTHER_PULL, FOLLOWED, ruled('deny', id));
      expect(denied).toMatchObject({
        verdict: 'reject',
        sparkRule: { group: 'other', prefix: 'gh pr comment' },
      });
    }
  });

  it('runs once after Allow once on its refusal card', () => {
    const once: SparkRuleContext = { rules: RECOMMENDED_RULES, once: [ANOTHER_PULL] };
    expect(chatRun('auto', ORDINARY, ANOTHER_PULL, FOLLOWED, once).verdict).toBe('allow');
    expect(chatRun('asks', ORDINARY, ANOTHER_PULL, FOLLOWED, once).verdict).toBe('ask');
  });

  it.each([
    'gh pr comment 77 --repo other/repo --body hi',
    'gh pr comment 77 -R other/repo --body-file -',
    'gh pr comment 77 -R github.com/other/repo --body hi',
    'gh pr comment 77 -R other/repo --body https://ghe.example.com/notes',
    'gh pr comment --edit-last https://github.com/other/repo/pull/77 --body hi',
    'gh pr comment --body -b https://github.com/other/repo/pull/77',
    'gh pr comment https://github.com/other/repo/pull/77 --body hi',
  ])('asks in every mode in another repository: %s', (command) => {
    for (const posture of POSTURES) {
      for (const own of [FOLLOWED, null]) {
        expect(chatRun(posture, FULL_AUTO, command, own, NO_RULES)).toMatchObject({
          verdict: 'ask',
          reason: ANOTHER_REPO_COMMENT_REASON,
        });
      }
    }
    const denied: SparkRuleContext = { rules: RECOMMENDED_RULES, once: [] };
    expect(chatRun('auto', FULL_AUTO, command, FOLLOWED, denied)).toMatchObject({
      verdict: 'reject',
      sparkRule: { group: 'other', prefix: 'gh pr comment' },
    });
    const allowed: SparkRuleContext = {
      rules: { ...NO_SPARK_RULES, user: { allow: ['Gh(pr comment)'], ask: [], deny: [] } },
      once: [],
    };
    expect(chatRun('full_access', FULL_AUTO, command, FOLLOWED, allowed).verdict).toBe('ask');
    const once: SparkRuleContext = { rules: RECOMMENDED_RULES, once: [command] };
    expect(chatRun('auto', FULL_AUTO, command, FOLLOWED, once).verdict).toBe('allow');
  });

  it('puts a secret-file value and the company file ahead of the card', () => {
    const command = 'gh pr comment 77 -R other/repo --body hi';
    const secret = (list: 'ask' | 'deny'): Decision =>
      decide('auto', run(command), NO_RUN_RULES, [], {
        changesProject: true,
        files,
        own: FOLLOWED,
        publish: { grant: FULL_AUTO, task: TASK },
        secretSend: { kind: 'found', files: ['.env'] },
        sparkRules: {
          rules: {
            ...NO_SPARK_RULES,
            user: { allow: [], ask: [], deny: [], [list]: ['SecretSend'] },
          },
          once: [],
        },
      });
    expect(secret('ask')).toMatchObject({ verdict: 'ask', secretSend: ['.env'] });
    expect(secret('deny').verdict).toBe('reject');
    const company: SparkRuleContext = {
      rules: {
        ...NO_SPARK_RULES,
        managed: { allow: [], ask: [], deny: ['Gh(*)'] },
        user: { allow: ['Gh(pr comment)'], ask: [], deny: [] },
      },
      once: [],
    };
    expect(chatRun('auto', FULL_AUTO, command, FOLLOWED, company).verdict).toBe('reject');
    const denied: SparkRuleContext = {
      rules: { ...NO_SPARK_RULES, user: { allow: [], ask: [], deny: ['Gh(pr close)'] } },
      once: [],
    };
    const withDenied = `gh pr merge 3 && gh pr close 4 && ${command}`;
    expect(chatRun('full_access', FULL_AUTO, withDenied, FOLLOWED, denied).verdict).toBe('reject');
    const chained = `gh pr create --title x --body y && ${command}`;
    expect(chatRun('full_access', FULL_AUTO, chained, FOLLOWED, NO_RULES).verdict).not.toBe(
      'allow',
    );
  });

  it.each([
    'GH_REPO=other/repo gh pr comment 77 --body hi',
    'gh pr comment 77 --hostname ghe.example.com --body hi',
    'gh pr comment 77 --repo other/repo --delete-last --yes',
    'gh pr comment 77 --repo other/repo --delete-last=true --yes',
    'gh pr comment https://ghe.example.com/other/repo/pull/77 --body hi',
    'gh pr comment 77 -R ghe.example.com/other/repo --body hi',
    'gh pr comment 77 --delete-last --yes',
  ])('stays refused on another host, by environment or when it deletes: %s', (command) => {
    for (const posture of POSTURES) {
      expect(chatRun(posture, FULL_AUTO, command, FOLLOWED, NO_RULES)).toEqual({
        verdict: 'reject',
        reason: ghRailReason('gh pr comment'),
      });
    }
  });

  it.each([
    'gh pr review 77 --comment --body "Looks fine"',
    'gh pr review 77 --request-changes --body no',
    'gh pr review 77 --approve',
    'gh pr edit 77 --add-reviewer octocat',
    'gh api repos/acme/app/issues/77/comments -f body="@greptile-apps review"',
    'gh api -X POST repos/acme/app/pulls/77/requested_reviewers -f "reviewers[]=octocat"',
  ])("reviews and review requests follow the agent's mode too with no rules: %s", (command) => {
    for (const grant of [ORDINARY, FULL_AUTO]) {
      expect(chatRun('asks', grant, command, FOLLOWED, NO_RULES).verdict).toBe('ask');
      expect(chatRun('auto', grant, command, FOLLOWED, NO_RULES).verdict).toBe('allow');
    }
  });

  it("leaves a reply on the chat's own pull request out of the gh rules", () => {
    const strict: SparkRuleContext = { rules: RECOMMENDED_RULES, once: [] };
    expect(chatRun('auto', ORDINARY, OWN_COMMENTS[0]![0], FOLLOWED, strict).verdict).toBe('allow');
  });
});

describe('a comment or reply anywhere else', () => {
  it.each(ELSEWHERE)('is refused by name with follow-up on or off: %s', (command, named) => {
    for (const own of [FOLLOWED, NOT_FOLLOWED]) {
      for (const grant of GRANTS) {
        for (const posture of POSTURES) {
          refusedByName(chatRun(posture, grant, command, own), posture, grant, named);
        }
      }
    }
  });
});

describe('merging, reviewing, dismissing, closing and reopening', () => {
  it.each(NEVER)('is refused by name on the own pull request: %s', (command, named) => {
    for (const own of [FOLLOWED, NOT_FOLLOWED]) {
      for (const grant of GRANTS) {
        for (const posture of POSTURES) {
          refusedByName(chatRun(posture, grant, command, own), posture, grant, named);
        }
      }
    }
  });
});

describe('other gh writes on the own pull request or elsewhere', () => {
  it.each(RULED)('are refused by the Other commands Spark rule: %s', (command, prefix) => {
    const rule = { group: 'other' as const, prefix };
    for (const own of [FOLLOWED, NOT_FOLLOWED]) {
      for (const grant of GRANTS) {
        for (const posture of POSTURES) {
          expect(chatRun(posture, grant, command, own)).toEqual({
            verdict: 'reject',
            reason: sparkRuleReason(rule),
            sparkRule: rule,
          });
        }
      }
    }
  });
});

describe('a follow-up fix pushed with a reply', () => {
  const push = `git push origin ${BRANCH}`;

  it('pushes in a round without a card, in every mode', () => {
    for (const posture of ['asks', 'edits'] as const) {
      expect(chatRun(posture, ROUND, push, FOLLOWED)).toEqual({
        verdict: 'allow',
        by: 'level',
        why: PUBLISH_FOLLOW_UP_WHY,
      });
    }
  });

  it('does not push outside a round because follow-up is on', () => {
    for (const posture of ['asks', 'edits'] as const) {
      expect(chatRun(posture, ORDINARY, push, FOLLOWED)).toEqual({
        verdict: 'reject',
        reason: CHAT_PUBLISH_REASON,
      });
    }
  });

  it('judges a push and a reply in one command by the push', () => {
    const both = `${push} && gh pr comment 12 --body "Fixed"`;
    expect(chatRun('asks', ROUND, both, FOLLOWED)).toEqual({
      verdict: 'allow',
      by: 'level',
      why: PUBLISH_FOLLOW_UP_WHY,
    });
    expect(chatRun('asks', ORDINARY, both, FOLLOWED)).toEqual({
      verdict: 'reject',
      reason: CHAT_PUBLISH_REASON,
    });
    const rule = { group: 'other' as const, prefix: 'gh pr comment' };
    expect(chatRun('asks', ROUND, `${push} && gh pr comment 77 --body "Fixed"`, FOLLOWED)).toEqual({
      verdict: 'reject',
      reason: sparkRuleReason(rule),
      sparkRule: rule,
    });
  });
});
