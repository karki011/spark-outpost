import { homedir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pushedHere, pushFolder, type ChatRepo } from '../pr-tracking/chat-repos.ts';
import { notFollowedReason } from '../spark-mcp/tools/pr-follow-up-tool.ts';
import { roundRunningNote } from '../workflow/chat-prompt-text.ts';
import { namedRepos, requestRoot } from '../workflow/send-context.ts';
import { resolveLine, roundPrompt, SEPARATE_AGENT_RULE } from './prompt.ts';
import { parseWorktrees, shippedFrom } from './round-place.ts';

const target = { repo: 'acme/widgets', number: 7, branch: 'feature/rename', round: 1 };

describe('linked worktrees', () => {
  it('reads each folder with the branch it holds', () => {
    const listed = [
      'worktree /repo\nHEAD 1111111111111111111111111111111111111111\nbranch refs/heads/main',
      'worktree /private/tmp/x\nHEAD 2222222222222222222222222222222222222222\nbranch refs/heads/feature/rename',
      'worktree /repo/.spark/worktrees/pr-1\nHEAD 3333333333333333333333333333333333333333\ndetached',
    ].join('\n\n');
    expect(parseWorktrees(`${listed}\n`)).toEqual([
      { path: '/repo', branch: 'main' },
      { path: '/private/tmp/x', branch: 'feature/rename' },
      { path: '/repo/.spark/worktrees/pr-1', branch: null },
    ]);
  });
});

describe('the round prompt', () => {
  it('says the agent works in the chat’s folder by default', () => {
    expect(roundPrompt(target, [])).toContain(SEPARATE_AGENT_RULE);
  });

  it('says the agent works in a checkout of the branch when the round stands apart', () => {
    const prompt = roundPrompt({ ...target, apart: true }, []);
    expect(prompt).not.toContain(SEPARATE_AGENT_RULE);
    expect(prompt).toContain(
      "working in a checkout of the pull request's branch feature/rename, not in the chat's own folder",
    );
  });
});

describe('resolving threads in a round', () => {
  const thread = { kind: 'review_comment' } as never;
  const check = { kind: 'check' } as never;

  it('is offered for fixed review threads once the push succeeded', () => {
    const line = resolveLine({ ...target, resolves: true }, [thread]);
    expect(line).toContain('you may resolve the review threads on PR #7 whose items you fixed');
    expect(line).toContain('Leave open every thread you pushed back on');
  });

  it('is not offered when Spark asks first or no review thread is in the round', () => {
    const refused = "Don't resolve review threads.";
    expect(resolveLine({ ...target, resolves: false }, [thread])).toBe(refused);
    expect(resolveLine({ ...target, resolves: true }, [check])).toBe(refused);
  });
});

describe('the note about a running round', () => {
  const round = { number: 7, round: 2, doing: 'Fixing 1 item' };

  it('says the round works in this folder', () => {
    expect(roundRunningNote(round)).toContain('is working in this folder right now on PR #7');
  });

  it('names the branch when the round works in its own checkout', () => {
    const note = roundRunningNote({ ...round, apart: 'feature/rename' });
    expect(note).toContain('in its own checkout of feature/rename, not in this folder');
    expect(note).not.toContain('working in this folder');
  });
});

describe('why Spark is not following a pull request up', () => {
  const row = {
    id: 'w',
    conversation_id: 'chat',
    opened_via: 'agent',
    outside: false,
    branch: 'feature/rename',
    task_id: 'task',
  };

  it.each([
    [null, 'Spark does not track PR #7'],
    [{ ...row, conversation_id: 'other' }, 'another chat tracks it'],
    [{ ...row, outside: true }, 'a repository this chat is not linked to'],
    [{ ...row, opened_via: 'discovery' }, 'this chat did not open it'],
    [row, "feature/rename is not this chat's own branch or checked out in its worktree"],
  ])('%j', (found, expected) => {
    const reason = notFollowedReason(7, found, 'chat');
    expect(reason).toContain(expected);
    expect(reason).toMatch(/setting is not the reason|would not change that/);
  });
});

describe('the root a command is judged against', () => {
  const roots = [
    { path: '/work/app', ignore: [] },
    { path: '/work/api', ignore: [] },
  ];

  it('is the linked folder the command runs in', () => {
    expect(requestRoot({ roots, cwd: '/work/api/src' })).toBe('/work/api');
    expect(requestRoot({ roots, cwd: '/work/app' })).toBe('/work/app');
  });

  it('is the deepest folder when linked folders nest', () => {
    const nested = [...roots, { path: '/work/app/api', ignore: [] }];
    expect(requestRoot({ roots: nested, cwd: '/work/app/api/src' })).toBe('/work/app/api');
    expect(requestRoot({ roots: nested, cwd: '/work/app/web' })).toBe('/work/app');
  });

  it('is the first folder when the command runs somewhere else', () => {
    expect(requestRoot({ roots, cwd: '/private/tmp/x' })).toBe('/work/app');
    expect(requestRoot({ roots, cwd: '/work/application' })).toBe('/work/app');
    expect(requestRoot({ roots, cwd: null })).toBe('/work/app');
  });
});

describe('a branch the chat pushed', () => {
  const repo = (name: string, pushed: string[]): ChatRepo => ({
    repo: { host: 'github.com', owner: 'acme', name },
    branches: pushed.map((branch) => ({ name: branch, kind: 'pushed' })),
  });
  const repos = [repo('app', ['feature/foo']), repo('api', [])];
  const at = (name: string) => ({ host: 'github.com', owner: 'acme', repo: name, number: 7 });

  it('trusts only a folder it can place: absolute, or under the home folder', () => {
    expect(pushFolder('/private/tmp/x')).toBe('/private/tmp/x');
    expect(pushFolder('~/work/api')).toBe(path.join(homedir(), 'work/api'));
    expect(pushFolder('./')).toBeNull();
    expect(pushFolder('./packages/api')).toBeNull();
    expect(pushFolder(null)).toBeNull();
  });

  it('counts only in the repository it was pushed to', () => {
    expect(pushedHere(repos, at('app'), 'feature/foo')).toBe(true);
    expect(pushedHere(repos, at('api'), 'feature/foo')).toBe(false);
    expect(pushedHere(repos, at('elsewhere'), 'feature/foo')).toBe(false);
  });
});

describe('the repository a command names', () => {
  it.each([
    ['gh pr comment 2960 --repo Acme/Api --body done', ['acme/api']],
    ['gh pr comment 2960 -R github.com/acme/api --body done', ['acme/api']],
    ['gh pr comment 2960 --repo=acme/api --body done', ['acme/api']],
    ['gh api -X POST repos/acme/api/pulls/2960/comments/5/replies -f body=x', ['acme/api']],
    ['gh pr comment https://github.com/acme/api/pull/7 --body done', ['acme/api']],
    ['gh api repos/{owner}/{repo}/pulls/7/comments', []],
    ['gh pr comment 2960 --body done', []],
    ['gh pr comment 1 -R acme/api && gh pr comment 2 -R acme/app', ['acme/api', 'acme/app']],
  ])('%s', (command, expected) => {
    expect(namedRepos(command)).toEqual(expected);
  });
});

describe('the remote Ship saved', () => {
  const place = { path: '/work/app/.spark/worktrees/follow-1', root: '/work/app' };

  it('applies only to a round placed in the folder Ship shipped from', () => {
    expect(shippedFrom('/work/app', place)).toBe(true);
    expect(shippedFrom(place.path, place)).toBe(true);
    expect(shippedFrom('/work/api', place)).toBe(false);
  });
});
