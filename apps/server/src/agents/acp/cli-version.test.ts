import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RunCommand } from '../../setup/command.ts';
import {
  atLeast,
  CLAUDE_MCP_STDIN_FROM,
  CLAUDE_SETTINGS_STDIN_FROM,
  claudeCliDelivery,
  cliVersion,
} from './cli-version.ts';

const reporting =
  (stdout: string, code = 0): RunCommand =>
  async () => ({ code, stdout, stderr: '' });

function bundledClaudeCodeVersion(): string {
  const adapter = createRequire(import.meta.url).resolve(
    '@agentclientprotocol/claude-agent-acp/package.json',
  );
  const sdk = join(
    dirname(createRequire(adapter).resolve('@anthropic-ai/claude-agent-sdk')),
    'package.json',
  );
  return (JSON.parse(readFileSync(sdk, 'utf8')) as { claudeCodeVersion: string }).claudeCodeVersion;
}

describe('atLeast', () => {
  it('compares versions numerically', () => {
    expect(atLeast('0.157.0', '0.99.0')).toBe(true);
    expect(atLeast('0.9.0', '0.149.1')).toBe(false);
    expect(atLeast('2.1.326', '2.1.326')).toBe(true);
  });
});

describe('cliVersion', () => {
  it('reads the version once per path', async () => {
    let calls = 0;
    const run: RunCommand = async () => {
      calls += 1;
      return { code: 0, stdout: 'codex-cli 0.157.0\n', stderr: '' };
    };
    expect(await cliVersion('/bin/codex-cached', run)).toBe('0.157.0');
    expect(await cliVersion('/bin/codex-cached', run)).toBe('0.157.0');
    expect(calls).toBe(1);
  });

  it('reads it again when the executable at that path is replaced', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'cli-version-')), 'claude');
    writeFileSync(path, '');
    utimesSync(path, 1_000, 1_000);
    expect(await cliVersion(path, reporting('2.1.301 (Claude Code)\n'))).toBe('2.1.301');
    utimesSync(path, 2_000, 2_000);
    expect(await cliVersion(path, reporting('2.1.326 (Claude Code)\n'))).toBe('2.1.326');
  });

  it('is unknown when the command fails or prints nothing useful', async () => {
    expect(await cliVersion('/bin/codex-fails', reporting('', 1))).toBeNull();
    expect(await cliVersion('/bin/codex-blank', reporting('hello'))).toBeNull();
    expect(
      await cliVersion('/bin/codex-throws', async () => {
        throw new Error('nope');
      }),
    ).toBeNull();
  });
});

describe('MCP servers and settings over stdin for Claude', () => {
  it('asks no more of a located CLI than the Claude Code bundled with the pinned Agent SDK', () => {
    expect(atLeast(bundledClaudeCodeVersion(), CLAUDE_MCP_STDIN_FROM)).toBe(true);
    expect(atLeast(bundledClaudeCodeVersion(), CLAUDE_SETTINGS_STDIN_FROM)).toBe(true);
  });

  it('uses stdin for each field a located Claude Code can read there, and the command line otherwise', async () => {
    const at = (version: string) => ({ CLAUDE_CODE_EXECUTABLE: `/bin/claude-${version}` });
    const run = (version: string) => reporting(`${version} (Claude Code)\n`);
    const both = (delivery: string) => ({
      mcpServersDelivery: delivery,
      settingsDelivery: delivery,
    });
    expect(await claudeCliDelivery(at('2.1.330'), run('2.1.330'))).toEqual(both('initialize'));
    expect(await claudeCliDelivery(at('2.2.0'), run('2.2.0'))).toEqual(both('initialize'));
    expect(await claudeCliDelivery(at('2.1.326'), run('2.1.326'))).toEqual({
      mcpServersDelivery: 'initialize',
      settingsDelivery: 'argv',
    });
    expect(await claudeCliDelivery(at('2.1.301'), run('2.1.301'))).toEqual(both('argv'));
    expect(await claudeCliDelivery(at('unknown'), reporting('', 1))).toEqual(both('argv'));
    expect(await claudeCliDelivery({}, run('2.2.0'))).toBeNull();
  });
});
