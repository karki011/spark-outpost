import { describe, expect, it } from 'vitest';
import { branchesOfPush, isBranchName } from './pushed-branches.ts';

describe('branches a push names', () => {
  it('keeps every name git allows', () => {
    for (const name of [
      'feature/oauth+pkce',
      'feature/oauth-pkce',
      'CP-52583_rename',
      'a@b',
      'v1.2',
    ]) {
      expect(isBranchName(name)).toBe(true);
    }
  });

  it('drops names git refuses, and names that read as options', () => {
    for (const name of [
      '-f',
      '--delete',
      'a..b',
      'a b',
      'a\u0007b',
      'a\u007fb',
      'a~1',
      'a^',
      'a:b',
      'a?',
      'a*',
      'a[1',
      'a\\b',
      'a@{1}',
      '@',
      'a//b',
      '/a',
      'a/',
      'a.',
      '.hidden',
      'a/.hidden',
      'a.lock',
      'a/b.lock/c',
      '',
    ]) {
      expect(isBranchName(name)).toBe(false);
    }
  });

  it('reads them from the command and from git’s own ref lines', () => {
    const output = [
      'To github.com:acme/widgets.git',
      ' * [new branch]      HEAD -> feature/oauth+pkce',
      '   1a2b3c4..5d6e7f8  main -> main',
      ' ! [rejected]        old -> old (fetch first)',
    ].join('\n');
    expect(branchesOfPush('git push -u origin CP-1', output)).toEqual([
      'CP-1',
      'feature/oauth+pkce',
      'main',
    ]);
  });
});
