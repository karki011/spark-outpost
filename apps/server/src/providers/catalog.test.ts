import { describe, expect, it } from 'vitest';
import { claudeInstall } from './catalog.ts';

describe('claudeInstall', () => {
  it('uses npm on macOS', () => {
    expect(claudeInstall('darwin').command).toBe('npm i -g @anthropic-ai/claude-code');
  });

  it("uses Anthropic's native installer through PowerShell on Windows", () => {
    const { command, hint } = claudeInstall('win32');
    expect(command).toContain('irm https://claude.ai/install.ps1 | iex');
    expect(command.startsWith('powershell ')).toBe(true);
    expect(hint).not.toContain('npm');
  });
});
