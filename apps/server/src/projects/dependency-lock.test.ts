import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import * as files from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stillRuns } from '../terminal/process-identity.ts';
import {
  DependencyLockBlocked,
  dependencyLockHeld,
  pendingDir,
  stopPreparing,
  takeDependencyLock,
  type DependencyLock,
} from './dependency-lock.ts';

vi.mock('node:fs/promises', { spy: true });
vi.mock('../terminal/process-identity.ts', { spy: true });

let root: string;
let pending: string;

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'spark-deps-lock-')));
  execFileSync('git', ['-C', root, 'init', '-q']);
  pending = (await pendingDir(root))!;
});

afterEach(() => {
  vi.mocked(stillRuns).mockReset();
  vi.mocked(files.rename).mockReset();
  rmSync(root, { recursive: true, force: true });
});

const lockDir = () => `${pending}.lock`;

describe('the lock on preparing a worktree’s dependencies', () => {
  it('is held by one owner at a time and is free again once released', async () => {
    const first = await takeDependencyLock(pending);
    expect(first).not.toBeNull();
    expect(await dependencyLockHeld(pending)).toBe(true);
    expect(await takeDependencyLock(pending)).toBeNull();
    await first!.release();
    expect(await dependencyLockHeld(pending)).toBe(false);
    expect(await takeDependencyLock(pending)).not.toBeNull();
  });

  it('is taken over from an owner that died', async () => {
    await takeDependencyLock(pending);
    vi.mocked(stillRuns).mockResolvedValueOnce(false);
    const next = await takeDependencyLock(pending);
    expect(next).not.toBeNull();
    expect(await takeDependencyLock(pending)).toBeNull();
  });

  it('is taken over from an owner that died while letting go of it', async () => {
    mkdirSync(lockDir());
    expect(await dependencyLockHeld(pending)).toBe(false);
    expect(await takeDependencyLock(pending)).not.toBeNull();
  });

  it('stays free when the owner that replaced a dead one releases it during another cleanup', async () => {
    await takeDependencyLock(pending);
    const { rename } = await vi.importActual<typeof files>('node:fs/promises');
    let replacement: DependencyLock | null = null;
    let released: Promise<void> | undefined;
    vi.mocked(stillRuns).mockImplementationOnce(async () => {
      vi.mocked(stillRuns).mockResolvedValueOnce(false);
      replacement = await takeDependencyLock(pending);
      return false;
    });
    vi.mocked(files.rename).mockImplementation(async (from, to) => {
      await rename(from, to);
      if (from === lockDir()) released ??= replacement?.release();
      await released;
    });
    expect(await takeDependencyLock(pending)).toBeNull();
    expect(replacement).not.toBeNull();
    released ??= replacement!.release();
    await released;
    expect(await dependencyLockHeld(pending)).toBe(false);
    expect(await takeDependencyLock(pending)).not.toBeNull();
  });

  it('says it is blocked when the folder refuses it and nobody holds it, and leaves nothing behind', async () => {
    const denied = Object.assign(new Error('denied'), { code: 'EACCES' });
    vi.mocked(files.rename).mockRejectedValue(denied);
    await expect(takeDependencyLock(pending)).rejects.toThrow(DependencyLockBlocked);
    expect(await files.readdir(join(root, '.git'))).not.toContainEqual(
      expect.stringContaining('spark-deps'),
    );
  });

  it('is held, not blocked, when the refusal comes from a live owner', async () => {
    await takeDependencyLock(pending);
    vi.mocked(files.rename).mockRejectedValue(
      Object.assign(new Error('denied'), { code: 'EPERM' }),
    );
    expect(await takeDependencyLock(pending)).toBeNull();
  });

  it('tells its owner to stop, and not the owner after it', async () => {
    const first = (await takeDependencyLock(pending))!;
    await stopPreparing(root, 0);
    expect(await first.stopAsked()).toBe(true);
    await first.release();
    const next = (await takeDependencyLock(pending))!;
    expect(await next.stopAsked()).toBe(false);
  });
});
