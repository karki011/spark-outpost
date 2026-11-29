import { describe, expect, it } from 'vitest';
import {
  adoptWindowsPath,
  expandWindowsVars,
  mergeWindowsPath,
  parseRegistryPath,
} from './windows-path.ts';

const REG_OUTPUT = [
  '',
  'HKEY_CURRENT_USER\\Environment',
  '    Path    REG_EXPAND_SZ    %USERPROFILE%\\AppData\\Roaming\\npm;C:\\Users\\me\\.local\\bin',
  '',
].join('\r\n');

describe('reading PATH from the Windows registry', () => {
  it('reads the Path value of reg query', () => {
    expect(parseRegistryPath(REG_OUTPUT)).toBe(
      '%USERPROFILE%\\AppData\\Roaming\\npm;C:\\Users\\me\\.local\\bin',
    );
    expect(
      parseRegistryPath('ERROR: The system was unable to find the specified registry key'),
    ).toBeNull();
  });

  it('expands %VARIABLES% and leaves unknown ones as they are', () => {
    expect(
      expandWindowsVars('%userprofile%\\bin;%NOPE%\\x', { USERPROFILE: 'C:\\Users\\me' }),
    ).toBe('C:\\Users\\me\\bin;%NOPE%\\x');
  });

  it('merges folders once, ignoring case, quotes and trailing slashes', () => {
    expect(mergeWindowsPath('C:\\Windows;"C:\\Tools\\"', 'c:\\windows;C:\\Tools;D:\\new')).toBe(
      'C:\\Windows;C:\\Tools\\;D:\\new',
    );
  });
});

describe('adopting the fresh Windows PATH at start', () => {
  it('adds Git, npm and folders the registry gained after Spark was started', async () => {
    const env: NodeJS.ProcessEnv = {
      Path: 'C:\\Windows\\System32',
      ProgramFiles: 'C:\\Program Files',
      APPDATA: 'C:\\Users\\me\\AppData\\Roaming',
      USERPROFILE: 'C:\\Users\\me',
    };
    const read = async (key: string) =>
      key.startsWith('HKCU')
        ? '%USERPROFILE%\\.local\\bin'
        : 'C:\\Windows\\System32;C:\\Program Files\\nodejs';
    await adoptWindowsPath(env, read, (dir) => dir === 'C:\\Program Files\\Git\\cmd');
    expect(env.Path).toBe(
      'C:\\Windows\\System32;C:\\Program Files\\nodejs;C:\\Users\\me\\.local\\bin;C:\\Program Files\\Git\\cmd',
    );
    expect(env.PATH).toBeUndefined();
  });

  it('keeps the PATH it has when the registry cannot be read', async () => {
    const env: NodeJS.ProcessEnv = { PATH: 'C:\\Windows' };
    await adoptWindowsPath(
      env,
      async () => null,
      () => false,
    );
    expect(env.PATH).toBe('C:\\Windows');
  });
});
