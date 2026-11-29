import { describe, expect, it } from 'vitest';
import { detectGit, gitMissing } from './git.ts';

describe('detectGit', () => {
  it('reports the installed version', async () => {
    const version = await detectGit(async () => ({ stdout: 'git version 2.50.1\n' }));
    expect(version).toBe('git version 2.50.1');
  });

  it('reports missing git when the command fails, as the macOS shim does', async () => {
    const version = await detectGit(async () => {
      throw new Error('xcrun: error: invalid active developer path');
    });
    expect(version).toBeNull();
  });
});

describe('gitMissing', () => {
  it('tells a Mac user to install the command line tools', () => {
    expect(gitMissing('darwin').detail).toContain('xcode-select --install');
  });

  it('tells a Windows user to install Git for Windows', () => {
    const { detail } = gitMissing('win32');
    expect(detail).toContain('winget install --id Git.Git -e');
    expect(detail).not.toContain('xcode-select');
  });
});
