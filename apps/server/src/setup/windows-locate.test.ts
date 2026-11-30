import { describe, expect, it } from 'vitest';
import { locateWindowsCli, type WindowsLocateDeps } from './windows-locate.ts';

const NPM_SHIM = [
  '@ECHO off',
  'GOTO start',
  ':start',
  'SETLOCAL',
  '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*',
].join('\r\n');

const CODEX_SHIM = [
  '@ECHO off',
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ') ELSE (',
  '  SET "_prog=node"',
  ')',
  '"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*',
].join('\r\n');

const NPM = 'C:\\Users\\me\\AppData\\Roaming\\npm';
const CLAUDE_EXE = `${NPM}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
const NATIVE = 'C:\\Users\\me\\.local\\bin\\claude.exe';

function deps(
  files: Record<string, string>,
  path: string,
  programs: string[] = Object.keys(files).filter((file) => file.endsWith('.exe')),
): WindowsLocateDeps {
  return {
    env: { Path: path, USERPROFILE: 'C:\\Users\\me', APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
    exists: (file) => file in files,
    read: (file) => files[file] ?? null,
    isProgram: (file) => programs.includes(file),
  };
}

describe('locateWindowsCli', () => {
  it('returns an .exe found on PATH', () => {
    expect(locateWindowsCli('claude', deps({ [NATIVE]: '' }, 'C:\\Users\\me\\.local\\bin'))).toBe(
      NATIVE,
    );
  });

  it("maps npm's claude.cmd to the package's native claude.exe", () => {
    const found = locateWindowsCli(
      'claude',
      deps({ [`${NPM}\\claude.cmd`]: NPM_SHIM, [CLAUDE_EXE]: '' }, NPM),
    );
    expect(found).toBe(CLAUDE_EXE);
  });

  it('finds the native installer and npm folder when PATH is stale', () => {
    expect(locateWindowsCli('claude', deps({ [NATIVE]: '' }, 'C:\\Windows'))).toBe(NATIVE);
    expect(
      locateWindowsCli('claude', deps({ [`${NPM}\\claude.cmd`]: NPM_SHIM, [CLAUDE_EXE]: '' }, '')),
    ).toBe(CLAUDE_EXE);
  });

  it('skips the placeholder npm leaves when its install step was blocked', () => {
    const found = locateWindowsCli(
      'claude',
      deps({ [`${NPM}\\claude.cmd`]: NPM_SHIM, [CLAUDE_EXE]: 'echo "Error"' }, NPM, []),
    );
    expect(found).toBeNull();
  });

  it('prefers a working native install over a blocked npm placeholder', () => {
    const found = locateWindowsCli(
      'claude',
      deps({ [`${NPM}\\claude.cmd`]: NPM_SHIM, [CLAUDE_EXE]: '', [NATIVE]: '' }, NPM, [NATIVE]),
    );
    expect(found).toBe(NATIVE);
  });

  it('keeps a shim that runs a node script, which Spark runs through node', () => {
    const codexJs = `${NPM}\\node_modules\\@openai\\codex\\bin\\codex.js`;
    const found = locateWindowsCli(
      'codex',
      deps({ [`${NPM}\\codex.cmd`]: CODEX_SHIM, [codexJs]: '' }, NPM),
    );
    expect(found).toBe(`${NPM}\\codex.cmd`);
  });

  it("keeps a .cmd that isn't in npm's shim format, like npm's own npm.cmd", () => {
    const npmCmd = 'C:\\Program Files\\nodejs\\npm.cmd';
    const text = ':: Created by npm\r\n"%NODE_EXE%" "%NPM_CLI_JS%" %*\r\n';
    expect(locateWindowsCli('npm', deps({ [npmCmd]: text }, 'C:\\Program Files\\nodejs'))).toBe(
      npmCmd,
    );
  });

  it('reports nothing when the CLI is not installed', () => {
    expect(locateWindowsCli('claude', deps({}, 'C:\\Windows'))).toBeNull();
  });
});
