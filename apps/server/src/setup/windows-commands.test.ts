import { describe, expect, it } from 'vitest';
import { runCommand } from './command.ts';
import { locateCli } from './verify.ts';

const onWindows = process.platform === 'win32';

describe.skipIf(!onWindows)('running real commands on Windows', () => {
  it('runs npm by its bare name, though it is a .cmd shim', async () => {
    const result = await runCommand('npm', ['--version'], 30_000);
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('finds git as a real program and runs it', async () => {
    const git = await locateCli('git', runCommand, null);
    expect(git).toMatch(/\.exe$/i);
    expect((await runCommand(git!, ['--version'], 30_000)).stdout).toMatch(/^git version/);
  });

  it('finds npm and runs what it found', async () => {
    const npm = await locateCli('npm', runCommand, null);
    expect(npm).not.toBeNull();
    expect((await runCommand(npm!, ['--version'], 30_000)).code).toBe(0);
  });
});
