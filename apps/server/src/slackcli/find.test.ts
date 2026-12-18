import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findSlackcli, slackcliDirs } from './find.ts';

const HOME = '/Users/me';

function deps(present: readonly string[], pathVariable = '/usr/bin') {
  return {
    managedDir: '/data/slackcli',
    pathVariable,
    home: HOME,
    runnable: async (file: string) => present.includes(file),
  };
}

describe.skipIf(process.platform === 'win32')('finding slackcli', () => {
  it('looks on the PATH first, then where Homebrew and the direct download put it', () => {
    expect(slackcliDirs(['/a', '/usr/local/bin'].join(path.delimiter), HOME)).toEqual([
      '/a',
      '/usr/local/bin',
      '/opt/homebrew/bin',
      '/Users/me/.local/bin',
    ]);
  });

  it('finds it outside the PATH an app started from the Dock gets', async () => {
    expect(await findSlackcli(deps(['/opt/homebrew/bin/slackcli']))).toBe(
      '/opt/homebrew/bin/slackcli',
    );
    expect(await findSlackcli(deps(['/Users/me/.local/bin/slackcli']))).toBe(
      '/Users/me/.local/bin/slackcli',
    );
  });

  it('prefers the PATH and reports nothing when it is not installed', async () => {
    const both = deps(['/tools/slackcli', '/opt/homebrew/bin/slackcli'], '/tools');
    expect(await findSlackcli(both)).toBe('/tools/slackcli');
    expect(await findSlackcli(deps([]))).toBeNull();
  });

  it('prefers the copy Spark installed', async () => {
    const both = deps(['/data/slackcli/slackcli', '/tools/slackcli'], '/tools');
    expect(await findSlackcli(both)).toBe('/data/slackcli/slackcli');
  });
});
