import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../persistence/db.ts';
import { memorySecretStore } from '../../setup/secrets.ts';
import {
  connectionFor,
  forgetGhCli,
  gitHubReachability,
  lastKnownGitHubReachability,
  type GitHubDeps,
} from './access.ts';

vi.mock('../../persistence/github-tokens.ts', () => ({
  gitHubToken: async () => savedTokenRow,
  saveGitHubToken: async () => undefined,
  deleteGitHubToken: async () => undefined,
}));

let savedTokenRow: { host: string } | null = null;

let commands: string[];
let clockNow: number;
let signedIn: boolean;
let authGate: Promise<void> | null;

function deps(): GitHubDeps {
  return {
    db: {} as Db,
    workspaceId: 'w',
    secrets: memorySecretStore(),
    fetch,
    locateGh: async () => {
      commands.push('locate');
      return '/usr/bin/gh';
    },
    runCommand: async () => runner(),
    now: () => clockNow,
  };
}

async function runner() {
  commands.push('auth');
  await authGate;
  return signedIn
    ? { code: 0, stdout: 'Logged in to github.com account octo', stderr: '' }
    : { code: 1, stdout: '', stderr: 'not logged in' };
}

beforeEach(() => {
  savedTokenRow = null;
  commands = [];
  clockNow = 0;
  signedIn = true;
  authGate = null;
});

describe('gitHubReachability', () => {
  it('runs the gh lookup once within the ttl and again after it', async () => {
    const shared = deps();
    const first = await gitHubReachability(shared);
    clockNow = 59_999;
    await gitHubReachability(shared);
    expect(first).toEqual({ saved: false, ghLogin: 'octo' });
    expect(commands).toEqual(['locate', 'auth']);
    clockNow = 60_000;
    await gitHubReachability(shared);
    expect(commands).toEqual(['locate', 'auth', 'locate', 'auth']);
  });

  it('shares one lookup between concurrent callers', async () => {
    const shared = deps();
    await Promise.all([gitHubReachability(shared), gitHubReachability(shared)]);
    expect(commands).toEqual(['locate', 'auth']);
  });

  it('sees a new sign-in after invalidation or the ttl', async () => {
    const shared = deps();
    signedIn = false;
    expect((await gitHubReachability(shared)).ghLogin).toBeNull();
    signedIn = true;
    expect((await gitHubReachability(shared)).ghLogin).toBeNull();
    forgetGhCli(shared);
    expect((await gitHubReachability(shared)).ghLogin).toBe('octo');
  });
});

describe('lastKnownGitHubReachability', () => {
  it('answers while a slow gh check still runs, then uses its result', async () => {
    const shared = deps();
    await lastKnownGitHubReachability(shared);
    clockNow = 120_000;
    signedIn = false;
    let finishCheck = () => {};
    authGate = new Promise((resolve) => (finishCheck = resolve));
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBe('octo');
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBe('octo');
    expect(commands).toEqual(['locate', 'auth', 'locate', 'auth']);
    finishCheck();
    await vi.waitFor(async () =>
      expect((await lastKnownGitHubReachability(shared)).ghLogin).toBeNull(),
    );
    expect(commands).toEqual(['locate', 'auth', 'locate', 'auth']);
  });

  it('waits for a new check once the answer is cleared', async () => {
    const shared = deps();
    await lastKnownGitHubReachability(shared);
    signedIn = false;
    forgetGhCli(shared);
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBeNull();
  });

  it('checks again before it repeats an old signed-out answer', async () => {
    const shared = deps();
    signedIn = false;
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBeNull();
    expect(commands).toEqual(['locate', 'auth']);
    signedIn = true;
    clockNow = 60_000;
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBe('octo');
    expect(commands).toEqual(['locate', 'auth', 'locate', 'auth']);
  });

  it('does not wait on an old signed-out answer when a token is saved', async () => {
    const shared = deps();
    signedIn = false;
    await lastKnownGitHubReachability(shared);
    savedTokenRow = { host: 'github.com' };
    await shared.secrets.set('github', 'ghp_test');
    clockNow = 60_000;
    authGate = new Promise(() => {});
    expect(await lastKnownGitHubReachability(shared)).toEqual({ saved: true, ghLogin: null });
    expect(commands).toEqual(['locate', 'auth', 'locate', 'auth']);
  });

  it('gives no GitHub connection from a signed-in answer that is out of date', async () => {
    const shared = deps();
    await lastKnownGitHubReachability(shared);
    signedIn = false;
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBe('octo');
    const repo = { host: 'github.com', owner: 'octo', name: 'camp' };
    expect(await connectionFor(shared, repo)).toBeNull();
    expect((await lastKnownGitHubReachability(shared)).ghLogin).toBeNull();
  });
});
