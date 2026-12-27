import { describe, expect, it } from 'vitest';
import { ownGhUse, ownPullReply, replyScopeNote, type OwnRepo } from './own-repo.ts';
import { publishStop } from './publish-policy.ts';

const BRANCH = 'spark/fix-dates-1a2b';
const OWN: OwnRepo = {
  host: 'github.com',
  slug: 'acme/app',
  branch: BRANCH,
  pull: 2202,
  replyPulls: [2202, 2960],
  followUp: 'on',
};
const words = (command: string) => command.split(' ').slice(1);

describe('replies on the chat’s pull requests', () => {
  it.each([
    'gh pr comment 2960 --body done',
    'gh pr comment #2960 --body done',
    'gh api -X POST repos/acme/app/pulls/2960/comments/55/replies -f body=Fixed',
    'gh api -X POST repos/{owner}/{repo}/issues/2960/comments -f body=Fixed',
    'gh pr comment 2202 --body done',
    'gh pr comment 2960 --repo acme/app --body done',
    'gh pr comment 2960 -R github.com/Acme/App --body done',
    'gh pr comment 2960 --repo=acme/app --body-file reply.md',
    'gh pr comment https://github.com/acme/app/pull/2960 --body done',
    'gh pr comment --body done',
  ])('%s is a reply on an own pull request', (command) => {
    expect(ownPullReply(words(command), OWN)).toBe(true);
  });

  it.each([
    'gh pr comment 31 --body done',
    'gh pr comment https://github.com/acme/app/pull/31 --body done',
    'gh pr comment https://github.com/acme/app --body done',
    'gh api -X POST repos/acme/app/pulls/31/comments/55/replies -f body=Fixed',
    'gh api -X POST repos/other/app/issues/2960/comments -f body=Fixed',
    'gh pr comment 2960 --delete-last',
    'gh pr comment 2960 -R other/app --body done',
    'gh pr comment 2960 -Rother/app --body done',
    'gh pr comment 2960 --repo acme/app --hostname ghe.example.com --body done',
  ])('%s is not', (command) => {
    expect(ownPullReply(words(command), OWN)).toBe(false);
  });

  it('lets the agent resolve threads when the chat owns a followed pull request', () => {
    const elsewhere: OwnRepo = { ...OWN, pull: null, replyPulls: [2960] };
    const none: OwnRepo = { ...OWN, pull: null, replyPulls: [] };
    const resolve =
      'gh api graphql -f query=mutation{resolveReviewThread(input:{threadId:"T1"}){thread{isResolved}}}';
    const merge =
      'gh api graphql -f query=mutation{mergePullRequest(input:{pullRequestId:"P"}){clientMutationId}}';
    expect(ownPullReply(words(resolve), elsewhere)).toBe(true);
    expect(ownPullReply(words(resolve), none)).toBe(false);
    expect(ownPullReply(words(merge), elsewhere)).toBe(false);
  });

  it('keeps opening and editing to the pull request on the folder’s own branch', () => {
    expect(ownGhUse(words('gh pr edit 2202 --title x'), OWN)).toBe(true);
    expect(ownGhUse(words('gh pr edit 2960 --title x'), OWN)).toBe(false);
  });

  it('allows no reply without a followed pull request', () => {
    const none: OwnRepo = { ...OWN, pull: null, replyPulls: [] };
    expect(ownPullReply(words('gh pr comment 2960 --body done'), none)).toBe(false);
    expect(ownPullReply(words('gh pr comment --body done'), none)).toBe(false);
  });

  it('needs the folder’s own pull request for a comment that names none', () => {
    const elsewhere: OwnRepo = { ...OWN, pull: null, replyPulls: [2960] };
    expect(ownPullReply(words('gh pr comment --body done'), elsewhere)).toBe(false);
    expect(ownPullReply(words('gh pr comment 2960 --body done'), elsewhere)).toBe(true);
  });
});

describe('a repository picked because the command named it', () => {
  const named: OwnRepo = { ...OWN, byName: true };

  it.each([
    'gh pr comment 2960 --repo acme/app --body done',
    'gh pr comment 2960 -Racme/app --body done',
    'gh pr comment https://github.com/acme/app/pull/2960 --body done',
    'gh api -X POST repos/acme/app/pulls/2960/comments/55/replies -f body=Fixed',
  ])('%s names it and is a reply there', (command) => {
    expect(ownPullReply(words(command), named)).toBe(true);
  });

  it.each([
    'gh pr comment --body done',
    'gh pr comment 2960 --body done',
    'gh pr comment 2960 --body --repo acme/app',
    'gh api -X POST repos/{owner}/{repo}/issues/2960/comments -f body=Fixed',
    'gh api graphql -f query=mutation{resolveReviewThread(input:{threadId:"T1"}){thread{isResolved}}}',
  ])('%s runs in the working folder and is not', (command) => {
    expect(ownPullReply(words(command), named)).toBe(false);
  });
});

describe('why a reply was refused', () => {
  const refused = 'gh api -X POST repos/acme/app/pulls/31/comments/55/replies -f body=Fixed';
  const task = { branch: BRANCH, protectedBranches: ['main'], pull: 2202 };
  const reasonFor = (own: OwnRepo) => publishStop(refused, task, own)?.reason ?? '';

  it('names the chat’s own pull requests when the setting is already on', () => {
    expect(reasonFor(OWN)).toContain(
      "Follow up on pull requests is already on. This chat's own open pull requests in acme/app are #2202, #2960",
    );
  });

  it('says the pull request was opened elsewhere when the chat has none', () => {
    expect(reasonFor({ ...OWN, pull: null, replyPulls: [] })).toContain(
      'the setting is not what is missing',
    );
  });

  it('says nothing about replies for a command that opens a pull request', () => {
    const opened = publishStop('gh pr create --head other --fill', task, OWN)?.reason ?? '';
    expect(opened).not.toContain('Follow up on pull requests is already on');
  });

  it('names the setting only when it is off or asks first', () => {
    expect(replyScopeNote({ ...OWN, followUp: 'off' })).toContain(
      'is off in Settings → Integrations → GitHub',
    );
    expect(replyScopeNote({ ...OWN, followUp: 'ask' })).toContain('asks before pushing');
    expect(replyScopeNote({ host: 'github.com', slug: 'acme/app', branch: BRANCH, pull: 1 })).toBe(
      null,
    );
  });
});
