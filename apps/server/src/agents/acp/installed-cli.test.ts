import { describe, expect, it } from 'vitest';
import { CODEX_CLI_EXPECTED, cliView, installedCli } from './installed-cli.ts';

describe('the installed agent CLI', () => {
  it('marks a Codex older than the adapter expects as out of date', () => {
    expect(cliView('codex', '0.150.0')).toEqual({
      command: 'codex',
      version: '0.150.0',
      outdated: true,
    });
    expect(cliView('codex', CODEX_CLI_EXPECTED)?.outdated).toBe(false);
    expect(cliView('codex', '0.174.0')?.outdated).toBe(false);
  });

  it('never calls an unreadable version out of date', () => {
    expect(cliView('codex', null)).toEqual({ command: 'codex', version: null, outdated: false });
  });

  it('reports nothing for an agent with no expected version', async () => {
    expect(cliView('claude', '2.1.326')).toBeNull();
    expect(await installedCli('claude', () => Promise.resolve('/bin/claude'))).toBeNull();
  });

  it('reads the version of the located Codex', async () => {
    const located = await installedCli(
      'codex',
      () => Promise.resolve('/opt/codex'),
      (path) => Promise.resolve(path === '/opt/codex' ? '0.160.2' : null),
    );
    expect(located).toEqual({ command: 'codex', version: '0.160.2', outdated: true });
    const missing = await installedCli('codex', () => Promise.resolve(null));
    expect(missing).toEqual({ command: 'codex', version: null, outdated: false });
  });
});
